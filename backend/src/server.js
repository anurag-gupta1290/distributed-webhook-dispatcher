const mongoose = require("mongoose");
require("dotenv").config();
const app = require("./app");
const { startWorker, stopWorker } = require("./workers/webhookWorker");

const PORT = Number(process.env.PORT || 5000);

async function start() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is required");
    process.exitCode = 1;
    return;
  }
  if (process.env.NODE_ENV === "production" && !process.env.CORS_ORIGIN) {
    console.error("CORS_ORIGIN is required in production");
    process.exitCode = 1;
    return;
  }
  await mongoose.connect(uri);
  console.log("MongoDB connected");
  startWorker();
  const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received; shutting down gracefully`);
    stopWorker();
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((error) => {
  console.error("Startup failed:", error.message);
  process.exitCode = 1;
});
