process.env.NODE_ENV = "test";

const http = require("http");
const { deliver } = require("../src/services/deliveryService");

let server;
let endpoint;
let receivedPayload;
let redirectedRequests;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/slow") {
      setTimeout(() => {
        if (!res.destroyed) res.end("late response");
      }, 150);
      return;
    }
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "/redirect-target" });
      res.end();
      return;
    }
    if (req.url === "/redirect-target") redirectedRequests += 1;
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (req.url === "/payload") receivedPayload = JSON.parse(Buffer.concat(chunks).toString());
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ received: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  receivedPayload = null;
  redirectedRequests = 0;
});

test("sends the original payload and records the destination response", async () => {
  const payload = { event: "user.signup", userId: "usr_test" };
  const result = await deliver(`${endpoint}/payload`, payload);

  expect(result.responseStatusCode).toBe(201);
  expect(receivedPayload).toEqual(payload);
  expect(result.duration).toBeGreaterThanOrEqual(0);
});

test("applies the configured outgoing request timeout", async () => {
  const previousTimeout = process.env.WEBHOOK_TIMEOUT_MS;
  process.env.WEBHOOK_TIMEOUT_MS = "40";
  try {
    const result = await deliver(`${endpoint}/slow`, { event: "slow" });
    expect(result.responseStatusCode).toBeNull();
    expect(result.error).toBeTruthy();
  } finally {
    if (previousTimeout === undefined) delete process.env.WEBHOOK_TIMEOUT_MS;
    else process.env.WEBHOOK_TIMEOUT_MS = previousTimeout;
  }
});

test("does not follow redirects", async () => {
  const result = await deliver(`${endpoint}/redirect`, { event: "redirect" });

  expect(result.responseStatusCode).toBe(302);
  expect(redirectedRequests).toBe(0);
});
