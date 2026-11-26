const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const webhookRoutes = require("./routes/webhooks");
const WebhookJob = require("./models/WebhookJob");
const { errorHandler } = require("./middleware/error");

const app = express();
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map((v) => v.trim()) : "*"
}));
app.use(express.json({ limit: process.env.REQUEST_SIZE_LIMIT || "100kb" }));

app.use("/api", rateLimit({
  windowMs: Number(process.env.API_RATE_WINDOW_MS || 60000),
  limit: Number(process.env.API_RATE_LIMIT || 120),
  standardHeaders: "draft-7",
  legacyHeaders: false
}));

app.get("/api/health", async (req, res) => {
  const mongoose = require("mongoose");
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    status: mongoose.connection.readyState === 1 ? "ok" : "degraded",
    mongo: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime())
  });
});
app.get("/api/webhooks/summary", async (req, res, next) => {
  try {
    const [total, success, failed, pending] = await Promise.all([
      WebhookJob.countDocuments(),
      WebhookJob.countDocuments({ status: "success" }),
      WebhookJob.countDocuments({ status: "failed" }),
      WebhookJob.countDocuments({ status: { $in: ["pending", "retrying", "processing"] } })
    ]);
    res.json({ total, success, failed, pending });
  } catch (error) { next(error); }
});
app.use("/api/webhooks", webhookRoutes);
app.use((req, res) => res.status(404).json({ error: "Route not found" }));
app.use(errorHandler);

module.exports = app;
