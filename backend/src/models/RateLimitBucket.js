const mongoose = require("mongoose");

const rateLimitBucketSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  tokens: { type: Number, required: true },
  capacity: { type: Number, required: true },
  refillPerSecond: { type: Number, required: true },
  updatedAt: { type: Date, required: true },
  allowed: { type: Boolean, default: false }
}, { timestamps: false });

module.exports = mongoose.model("RateLimitBucket", rateLimitBucketSchema);
