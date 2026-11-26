const { z } = require("zod");
const mongoose = require("mongoose");
const WebhookJob = require("../models/WebhookJob");
const DeliveryLog = require("../models/DeliveryLog");
const { validateDestinationUrl } = require("../utils/urlSecurity");
const { AppError } = require("../middleware/error");

const dispatchSchema = z.object({
  destinationUrl: z.string().min(1),
  eventId: z.string().trim().min(1).max(200),
  payload: z.record(z.string(), z.unknown())
});
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["pending", "processing", "success", "failed", "retrying"]).optional()
});
const logPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

async function dispatch(req, res, next) {
  try {
    const input = dispatchSchema.parse(req.body);
    let destinationUrl;
    try { destinationUrl = await validateDestinationUrl(input.destinationUrl); }
    catch (error) { throw new AppError(error.message, 400); }

    const job = await WebhookJob.create({
      destinationUrl,
      eventId: input.eventId,
      payload: input.payload,
      status: "pending",
      attemptCount: 0,
      maxRetries: 3
    });
    return res.status(202).json({ status: "queued", jobId: job._id.toString() });
  } catch (error) {
    next(error);
  }
}

async function listJobs(req, res, next) {
  try {
    const { page, limit, status } = paginationSchema.parse(req.query);
    const filter = status ? { status } : {};
    const [items, total] = await Promise.all([
      WebhookJob.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      WebhookJob.countDocuments(filter)
    ]);
    res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
}

async function getJob(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new AppError("Job not found", 404);
    const job = await WebhookJob.findById(req.params.id).lean();
    if (!job) throw new AppError("Job not found", 404);
    res.json(job);
  } catch (error) { next(error); }
}

async function getLogs(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new AppError("Job not found", 404);
    if (!await WebhookJob.exists({ _id: req.params.id })) throw new AppError("Job not found", 404);
    const { page, limit } = logPaginationSchema.parse(req.query);
    const filter = { jobId: req.params.id };
    const [items, total] = await Promise.all([
      DeliveryLog.find(filter).sort({ attemptedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      DeliveryLog.countDocuments(filter)
    ]);
    res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
}

async function getJobStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new AppError("Job not found", 404);
    const job = await WebhookJob.findById(req.params.id).select("status attemptCount nextRetryAt lastError lastResponseStatus").lean();
    if (!job) throw new AppError("Job not found", 404);
    res.json(job);
  } catch (error) { next(error); }
}

module.exports = { dispatch, listJobs, getJob, getLogs, getJobStatus };
