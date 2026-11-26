process.env.NODE_ENV = "test";

const request = require("supertest");
const mongoose = require("mongoose");

const mockJobs = [];
const mockLogs = [];

jest.mock("../src/models/WebhookJob", () => ({
  create: jest.fn(async (data) => {
    const job = { _id: "507f1f77bcf86cd799439011", createdAt: new Date(), attemptCount: 0, maxRetries: 3, ...data };
    mockJobs.push(job);
    return job;
  }),
  countDocuments: jest.fn(async (filter) => {
    if (!filter) return mockJobs.length;
    if (filter.status && typeof filter.status === "object") return mockJobs.filter((job) => filter.status.$in.includes(job.status)).length;
    return mockJobs.filter((job) => job.status === filter.status).length;
  }),
  find: jest.fn(() => ({
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => mockJobs.slice()
  })),
  findById: jest.fn((id) => ({
    select() { return this; },
    lean: async () => mockJobs.find((job) => job._id === id) || null
  })),
  exists: jest.fn(async (filter) => mockJobs.find((job) => job._id === filter._id) ? {} : null),
  deleteMany: jest.fn(async () => { mockJobs.length = 0; })
}));

jest.mock("../src/models/DeliveryLog", () => ({
  create: jest.fn(async (data) => { mockLogs.push({ _id: "507f191e810c19729de860ea", ...data }); }),
  countDocuments: jest.fn(async () => mockLogs.length),
  find: jest.fn(() => ({
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => mockLogs.slice()
  })),
  deleteMany: jest.fn(async () => { mockLogs.length = 0; })
}));

const app = require("../src/app");

beforeAll(() => {
  Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });
});

beforeEach(() => {
  mockJobs.length = 0;
  mockLogs.length = 0;
});

test("accepts and persists a valid webhook job", async () => {
  const response = await request(app).post("/api/webhooks/dispatch").send({
    destinationUrl: "http://localhost:45678/hook",
    eventId: "evt_123",
    payload: { event: "user.signup", userId: "usr_999" }
  });
  expect(response.status).toBe(202);
  expect(response.body.status).toBe("queued");
  expect(response.body.jobId).toBeTruthy();
  expect(mockJobs).toHaveLength(1);
});

test("rejects invalid payload and missing or invalid destinations", async () => {
  const missing = await request(app).post("/api/webhooks/dispatch").send({ eventId: "evt", payload: {} });
  expect(missing.status).toBe(400);
  const invalid = await request(app).post("/api/webhooks/dispatch").send({
    destinationUrl: "not-a-url",
    eventId: "evt",
    payload: {}
  });
  expect(invalid.status).toBe(400);

  const malformedJson = await request(app)
    .post("/api/webhooks/dispatch")
    .set("Content-Type", "application/json")
    .send("{invalid");
  expect(malformedJson.status).toBe(400);
});

test("validates pagination and job status query parameters", async () => {
  expect((await request(app).get("/api/webhooks/jobs?page=0")).status).toBe(400);
  expect((await request(app).get("/api/webhooks/jobs?status=unknown")).status).toBe(400);
});

test("retrieves jobs, status, and delivery logs", async () => {
  mockJobs.push({
    _id: "507f1f77bcf86cd799439011",
    destinationUrl: "https://example.com/hook",
    eventId: "evt_detail",
    payload: { ok: true },
    status: "success",
    attemptCount: 1,
    maxRetries: 3,
    createdAt: new Date()
  });
  mockLogs.push({
    _id: "507f191e810c19729de860ea",
    jobId: "507f1f77bcf86cd799439011",
    attemptNumber: 1,
    status: "success",
    responseStatusCode: 200,
    duration: 12
  });

  expect((await request(app).get("/api/webhooks/jobs")).status).toBe(200);
  expect((await request(app).get("/api/webhooks/jobs/507f1f77bcf86cd799439011")).status).toBe(200);
  expect((await request(app).get("/api/webhooks/jobs/507f1f77bcf86cd799439011/status")).status).toBe(200);
  expect((await request(app).get("/api/webhooks/jobs/507f1f77bcf86cd799439011/logs")).status).toBe(200);
});

test("health reports database connectivity", async () => {
  const response = await request(app).get("/api/health");
  expect(response.status).toBe(200);
  expect(response.body.status).toBe("ok");
});
