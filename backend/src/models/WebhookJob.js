const mongoose = require("mongoose");

const processingLockSchema = new mongoose.Schema({
  workerId: String,
  expiresAt: Date
}, { _id: false });

const webhookJobSchema = new mongoose.Schema({
  destinationUrl: { type: String, required: true, index: true },
  eventId: { type: String, required: true, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  status: {
    type: String,
    enum: ["pending", "processing", "success", "failed", "retrying"],
    default: "pending",
    index: true
  },
  attemptCount: { type: Number, default: 0, min: 0 },
  maxRetries: { type: Number, default: 3, min: 0 },
  nextRetryAt: { type: Date, default: null },
  processingLock: { type: processingLockSchema, default: null },
  lastError: { type: String, default: null },
  lastResponseStatus: { type: Number, default: null },
  completedAt: { type: Date, default: null }
}, { timestamps: true, toJSON: { virtuals: true } });

webhookJobSchema.index({ status: 1, nextRetryAt: 1, "processingLock.expiresAt": 1 });
webhookJobSchema.index({ createdAt: -1 });

module.exports = mongoose.model("WebhookJob", webhookJobSchema);
