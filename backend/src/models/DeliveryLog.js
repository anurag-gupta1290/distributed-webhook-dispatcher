const mongoose = require("mongoose");

const deliveryLogSchema = new mongoose.Schema({
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: "WebhookJob", required: true, index: true },
  eventId: { type: String, required: true },
  destinationUrl: { type: String, required: true },
  attemptNumber: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["success", "failed", "retrying"], required: true },
  responseStatusCode: { type: Number, default: null },
  responseBodySummary: { type: String, default: null },
  errorMessage: { type: String, default: null },
  duration: { type: Number, default: 0 },
  attemptedAt: { type: Date, default: Date.now },
  nextRetryAt: { type: Date, default: null },
  retryScheduled: { type: Boolean, default: false }
}, { timestamps: false });

deliveryLogSchema.index({ jobId: 1, attemptedAt: -1 });

module.exports = mongoose.model("DeliveryLog", deliveryLogSchema);
