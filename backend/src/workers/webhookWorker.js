const { randomUUID } = require("crypto");
const WebhookJob = require("../models/WebhookJob");
const DeliveryLog = require("../models/DeliveryLog");
const { deliver } = require("../services/deliveryService");
const { consumeDestinationToken } = require("../services/rateLimiter");

const workerId = randomUUID();

function backoffForRetry(retryNumber) {
  return 2000 * (2 ** (retryNumber - 1));
}

function isRetryable(statusCode, error) {
  if (error?.code === "ERR_DESTINATION_REJECTED") return false;
  if (error) return true;
  return statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}

async function recoverExpiredLocks() {
  await WebhookJob.updateMany(
    {
      status: "processing",
      "processingLock.expiresAt": { $lte: new Date() }
    },
    {
      $set: { status: "pending", processingLock: null },
    }
  );
}

async function claimOneJob() {
  await recoverExpiredLocks();
  const now = new Date();
  const leaseDuration = Math.max(
    Number(process.env.WORKER_LOCK_MS || 30000),
    Number(process.env.WEBHOOK_TIMEOUT_MS || 10000) + 5000
  );
  const leaseExpires = new Date(now.getTime() + leaseDuration);

  return WebhookJob.findOneAndUpdate(
    {
      $or: [
        { status: "pending" },
        { status: "retrying", nextRetryAt: { $lte: now } }
      ]
    },
    {
      $set: {
        status: "processing",
        processingLock: { workerId, expiresAt: leaseExpires },
        nextRetryAt: null
      }
    },
    { sort: { createdAt: 1 }, returnDocument: "after" }
  );
}

async function processClaimedJob(job) {
  if (!(await consumeDestinationToken(job.destinationUrl))) {
    await WebhookJob.updateOne(
      { _id: job._id, "processingLock.workerId": workerId },
      {
        $set: {
          status: "retrying",
          nextRetryAt: new Date(Date.now() + 1000),
          processingLock: null,
          lastError: "Destination rate limit reached"
        }
      }
    );
    return;
  }

  const attempt = await WebhookJob.findOneAndUpdate(
    {
      _id: job._id,
      "processingLock.workerId": workerId,
      "processingLock.expiresAt": { $gt: new Date() }
    },
    { $inc: { attemptCount: 1 } },
    { returnDocument: "after" }
  );
  if (!attempt) return;
  const attemptNumber = attempt.attemptCount;
  const result = await deliver(job.destinationUrl, job.payload);
  const statusCode = result.responseStatusCode;
  const errorMessage = result.error?.code
    ? `${result.error.code}: ${result.error.message}`
    : result.error?.message || null;
  const retryable = isRetryable(statusCode, result.error);

  if (!retryable && statusCode >= 200 && statusCode < 300) {
    await DeliveryLog.create({
      jobId: job._id,
      eventId: job.eventId,
      destinationUrl: job.destinationUrl,
      attemptNumber,
      status: "success",
      responseStatusCode: statusCode,
      responseBodySummary: result.responseBodySummary,
      duration: result.duration,
      attemptedAt: new Date()
    });
    await WebhookJob.updateOne(
      { _id: job._id, "processingLock.workerId": workerId },
      {
        $set: {
          status: "success",
          lastResponseStatus: statusCode,
          lastError: null,
          completedAt: new Date(),
          processingLock: null
        }
      }
    );
    return;
  }

  const retriesRemaining = attemptNumber <= job.maxRetries;
  if (retryable && retriesRemaining) {
    let delay = backoffForRetry(attemptNumber);
    const retryAfter = result.retryAfter;
    if (statusCode === 429 && retryAfter) {
      const seconds = Number(retryAfter);
      const parsed = Number.isFinite(seconds) && seconds >= 0
        ? seconds * 1000
        : Math.max(0, Date.parse(retryAfter) - Date.now());
      if (parsed > 0) delay = parsed;
    }
    const nextRetryAt = new Date(Date.now() + Math.min(delay, 60000));
    await DeliveryLog.create({
      jobId: job._id,
      eventId: job.eventId,
      destinationUrl: job.destinationUrl,
      attemptNumber,
      status: "retrying",
      responseStatusCode: statusCode,
      responseBodySummary: result.responseBodySummary,
      errorMessage,
      duration: result.duration,
      attemptedAt: new Date(),
      nextRetryAt,
      retryScheduled: true
    });
    await WebhookJob.updateOne(
      { _id: job._id, "processingLock.workerId": workerId },
      {
        $set: {
          status: "retrying",
          nextRetryAt,
          lastError: errorMessage || `HTTP ${statusCode}`,
          lastResponseStatus: statusCode,
          processingLock: null
        }
      }
    );
    return;
  }

  await DeliveryLog.create({
    jobId: job._id,
    eventId: job.eventId,
    destinationUrl: job.destinationUrl,
    attemptNumber,
    status: "failed",
    responseStatusCode: statusCode,
    responseBodySummary: result.responseBodySummary,
    errorMessage: errorMessage || (statusCode ? `HTTP ${statusCode}` : "Delivery failed"),
    duration: result.duration,
    attemptedAt: new Date()
  });
  await WebhookJob.updateOne(
    { _id: job._id, "processingLock.workerId": workerId },
    {
      $set: {
        status: "failed",
        lastError: errorMessage || (statusCode ? `HTTP ${statusCode}` : "Delivery failed"),
        lastResponseStatus: statusCode,
        completedAt: new Date(),
        processingLock: null
      }
    }
  );
}

async function workerLoop() {
  while (workerLoop.running) {
    const interval = Number(process.env.WORKER_POLL_MS || 1000);
    try {
      const job = await claimOneJob();
      if (job) await processClaimedJob(job);
    } catch (error) {
      console.error("Worker cycle failed:", error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
workerLoop.running = false;

function startWorker() {
  workerLoop.running = true;
  workerLoop();
}

function stopWorker() {
  workerLoop.running = false;
}

module.exports = {
  startWorker,
  stopWorker,
  processClaimedJob,
  claimOneJob,
  recoverExpiredLocks
};
