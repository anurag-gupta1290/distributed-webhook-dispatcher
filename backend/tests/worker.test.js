const mockUpdateMany = jest.fn(async () => ({ modifiedCount: 0 }));
const mockFindOneAndUpdate = jest.fn();
const mockUpdateOne = jest.fn(async () => ({ modifiedCount: 1 }));
const mockConsumeToken = jest.fn(async () => true);
const mockDeliver = jest.fn();
const mockCreateLog = jest.fn(async () => ({}));

jest.mock("../src/models/WebhookJob", () => ({
  updateMany: (...args) => mockUpdateMany(...args),
  findOneAndUpdate: (...args) => mockFindOneAndUpdate(...args),
  updateOne: (...args) => mockUpdateOne(...args)
}));
jest.mock("../src/models/DeliveryLog", () => ({
  create: (...args) => mockCreateLog(...args)
}));
jest.mock("../src/services/deliveryService", () => ({
  deliver: (...args) => mockDeliver(...args)
}));
jest.mock("../src/services/rateLimiter", () => ({
  consumeDestinationToken: (...args) => mockConsumeToken(...args)
}));

const {
  processClaimedJob,
  claimOneJob,
  recoverExpiredLocks
} = require("../src/workers/webhookWorker");

const job = {
  _id: "507f1f77bcf86cd799439011",
  destinationUrl: "https://hooks.example.test/receive",
  eventId: "evt_worker",
  payload: { event: "check" },
  attemptCount: 0,
  maxRetries: 3
};

beforeEach(() => {
  jest.clearAllMocks();
  mockConsumeToken.mockResolvedValue(true);
  mockFindOneAndUpdate.mockResolvedValue({ attemptCount: 1 });
});

test("records successful delivery and marks the job successful", async () => {
  mockDeliver.mockResolvedValue({
    duration: 15,
    responseStatusCode: 204,
    responseBodySummary: null
  });

  await processClaimedJob(job);

  expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ _id: job._id }),
    { $inc: { attemptCount: 1 } },
    { returnDocument: "after" }
  );
  expect(mockCreateLog).toHaveBeenCalledWith(expect.objectContaining({
    attemptNumber: 1,
    status: "success",
    responseStatusCode: 204
  }));
  expect(mockUpdateOne).toHaveBeenLastCalledWith(
    expect.any(Object),
    expect.objectContaining({ $set: expect.objectContaining({ status: "success" }) })
  );
});

test("schedules a retry for 429 and 5xx responses", async () => {
  mockDeliver.mockResolvedValue({
    duration: 10,
    responseStatusCode: 503,
    responseBodySummary: "unavailable"
  });

  await processClaimedJob(job);

  expect(mockCreateLog).toHaveBeenCalledWith(expect.objectContaining({
    attemptNumber: 1,
    status: "retrying",
    retryScheduled: true,
    nextRetryAt: expect.any(Date)
  }));
  expect(mockUpdateOne).toHaveBeenLastCalledWith(
    expect.any(Object),
    expect.objectContaining({ $set: expect.objectContaining({ status: "retrying" }) })
  );
});

test("does not retry permanent 4xx or rejected destinations", async () => {
  mockDeliver.mockResolvedValue({
    duration: 10,
    responseStatusCode: 403,
    error: null
  });
  await processClaimedJob(job);
  expect(mockCreateLog).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));

  jest.clearAllMocks();
  mockConsumeToken.mockResolvedValue(true);
  mockFindOneAndUpdate.mockResolvedValue({ attemptCount: 1 });
  mockDeliver.mockResolvedValue({
    duration: 1,
    responseStatusCode: null,
    error: Object.assign(new Error("blocked network"), { code: "ERR_DESTINATION_REJECTED" })
  });
  await processClaimedJob(job);
  expect(mockCreateLog).toHaveBeenCalledWith(expect.objectContaining({
    status: "failed",
    errorMessage: "ERR_DESTINATION_REJECTED: blocked network"
  }));
});

test("recovers expired leases and atomically claims eligible jobs", async () => {
  mockFindOneAndUpdate.mockResolvedValue({ _id: job._id });

  await recoverExpiredLocks();
  expect(mockUpdateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      status: "processing",
      "processingLock.expiresAt": expect.objectContaining({ $lte: expect.any(Date) })
    }),
    expect.objectContaining({ $set: expect.objectContaining({ status: "pending" }) })
  );

  const claimed = await claimOneJob();
  expect(claimed._id).toBe(job._id);
  expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ $or: expect.arrayContaining([
      { status: "pending" },
      expect.objectContaining({ status: "retrying" })
    ]) }),
    expect.objectContaining({ $set: expect.objectContaining({ status: "processing" }) }),
    expect.objectContaining({ returnDocument: "after" })
  );
});
