# Distributed Webhook Dispatcher

A production-oriented MERN webhook ingestion and delivery system. The API persists jobs in MongoDB, acknowledges work with HTTP 202, and a separate worker claims and delivers jobs with leases, retries, destination rate limiting, and persistent attempt logs.

## Architecture

- React/Vite dashboard calls the Express REST API.
- Express validates and persists jobs before acknowledgment.
- MongoDB stores jobs, delivery logs, and persistent per-destination token buckets.
- A background worker atomically claims jobs using a processing lease. Expired leases are requeued after server restarts.
- Delivery is separate from ingestion and never blocks the HTTP 202 response.

## Stack

Node.js, Express 5, Mongoose, Zod, Axios, MongoDB, React, Vite, Jest, Supertest.

## Installation

```bash
cd backend
npm install
cp .env.example .env

cd ../frontend
npm install
cp .env.example .env
```

Configure MongoDB in `backend/.env`, then run:

```bash
cd backend
npm run dev

# second terminal
cd frontend
npm run dev
```

Open `http://localhost:5173`.

## Environment Variables

| Variable | Purpose | Default |
|---|---|---|
| `MONGODB_URI` | MongoDB/Atlas connection URI | required |
| `PORT` | API port | 5000 |
| `CORS_ORIGIN` | Comma-separated dashboard origins | `*` |
| `NODE_ENV` | Environment mode | development |
| `WEBHOOK_TIMEOUT_MS` | Outgoing request timeout | 10000 |
| `WORKER_POLL_MS` | Worker poll interval | 1000 |
| `WORKER_LOCK_MS` | Job processing lease | 30000 |
| `DESTINATION_RATE_LIMIT_CAPACITY` | Destination bucket capacity | 5 |
| `DESTINATION_RATE_LIMIT_PER_SECOND` | Destination token refill | 1 |
| `API_RATE_LIMIT` | API requests per window | 120 |
| `API_RATE_WINDOW_MS` | API rate-limit window | 60000 |

## MongoDB

Create a MongoDB Atlas cluster or use local MongoDB. Create a database user with read/write access, allow the application's network, and set `MONGODB_URI` to the Atlas URI. Required collections are created automatically by Mongoose.

## API

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/webhooks/dispatch` | Queue a job |
| GET | `/api/webhooks/jobs` | Paginated jobs |
| GET | `/api/webhooks/jobs/:id` | Job detail |
| GET | `/api/webhooks/jobs/:id/status` | Status summary |
| GET | `/api/webhooks/jobs/:id/logs` | Paginated attempt history |
| GET | `/api/webhooks/summary` | Dashboard counts |
| GET | `/api/health` | Health check |

Sample request:

```bash
curl -X POST http://localhost:5000/api/webhooks/dispatch \
  -H "Content-Type: application/json" \
  -d '{"destinationUrl":"https://example.com/webhook","eventId":"evt_123456","payload":{"event":"user.signup","userId":"usr_999"}}'
```

## Retry Strategy

The initial attempt plus three retries is permitted. Retry delays are 2 seconds, 4 seconds, and 8 seconds. HTTP 429 and 5xx responses and network/timeout errors retry. Permanent 4xx responses do not retry. A `Retry-After` duration is honored for 429 responses and capped at 60 seconds. Retries are scheduled in MongoDB rather than blocking the worker loop.

## Destination Rate Limiting

Each destination URL has a MongoDB-backed token bucket. Tokens refill at `DESTINATION_RATE_LIMIT_PER_SECOND`, up to `DESTINATION_RATE_LIMIT_CAPACITY`; a delivery consumes one token. Atomic MongoDB updates support multiple application instances. The bucket is only a best-effort shared limiter; strict global ordering depends on MongoDB latency and availability. The API has a separate Express in-memory rate limit.

## Security and SSRF

The ingestion and delivery services reject credentials, non-HTTPS URLs in production, localhost in production, loopback/link-local/private addresses, and blocked network ranges. DNS answers are revalidated before delivery. Redirects are disabled. Localhost HTTP is allowed outside production. Development restrictions are stronger than many simple demos but DNS rebinding remains an operational residual risk; deployment should use private DNS controls or an egress proxy for stronger guarantees.

Do not commit `.env` or MongoDB credentials. CORS, Helmet, JSON size limits, API rate limits, and reduced log fields are configured.

## Testing

```bash
cd backend
npm test
```

Tests use Supertest with mocked persistence/delivery services for API and worker behavior, plus address classification cases. They do not contact arbitrary public destinations or exercise actual multi-process locking; live MongoDB checks should use a controlled local receiver.

## Build

```bash
cd frontend
npm run build
```

## Deployment

1. Create a MongoDB Atlas cluster and database user.
2. Add the backend and frontend as separate Render services using `render.yaml`, or configure manually.
3. Set backend `MONGODB_URI`, `CORS_ORIGIN`, `NODE_ENV=production`, and destination/API variables.
4. Set frontend `VITE_API_URL` to the backend HTTPS origin.
5. Verify `/api/health` and dispatch a test job to a public HTTPS endpoint you control.

Render's static site response and SPA routing do not require API routes. If hosting under one domain, configure `VITE_API_URL` appropriately and CORS.

## Known Limitations

- API-level rate limiting is process-local, while destination throttling is stored in MongoDB.
- DNS rebinding can be further hardened with a pinned egress HTTP agent and DNS-cache controls.
- Worker polling is intentionally bounded rather than an external queue service.
- Response bodies are summarized to 500 characters.
