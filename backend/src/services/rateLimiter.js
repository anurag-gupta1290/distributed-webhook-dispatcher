const RateLimitBucket = require("../models/RateLimitBucket");

async function consumeDestinationToken(destinationUrl) {
  const capacity = Number(process.env.DESTINATION_RATE_LIMIT_CAPACITY || 5);
  const refill = Number(process.env.DESTINATION_RATE_LIMIT_PER_SECOND || 1);

  const bucket = await RateLimitBucket.findOneAndUpdate(
    { _id: destinationUrl },
    [
      {
        $set: {
          _rateElapsed: {
            $divide: [
              { $subtract: ["$$NOW", { $ifNull: ["$updatedAt", "$$NOW"] }] },
              1000
            ]
          },
          _refillPerSecond: refill,
          _capacity: capacity
        }
      },
      {
        $set: {
          _refilled: {
            $min: [
              "$_capacity",
              { $add: [
                { $ifNull: ["$tokens", capacity] },
                { $multiply: ["$_rateElapsed", "$_refillPerSecond"] }
              ] }
            ]
          }
        }
      },
      {
        $set: {
          allowed: { $gte: ["$_refilled", 1] },
          tokens: {
            $let: {
              vars: { refilled: "$_refilled" },
              in: {
                $cond: [
                  { $gte: ["$$refilled", 1] },
                  { $subtract: ["$$refilled", 1] },
                  "$$refilled"
                ]
              }
            }
          },
          capacity,
          refillPerSecond: refill,
          updatedAt: "$$NOW"
        }
      },
      { $unset: ["_rateElapsed", "_refillPerSecond", "_capacity", "_refilled"] }
    ],
    { upsert: true, returnDocument: "after", updatePipeline: true }
  );

  if (!bucket) return false;
  return bucket.allowed === true;
}

module.exports = { consumeDestinationToken };
