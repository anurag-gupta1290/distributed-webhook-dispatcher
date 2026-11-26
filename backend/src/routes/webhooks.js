const express = require("express");
const controller = require("../controllers/webhookController");

const router = express.Router();
router.post("/dispatch", controller.dispatch);
router.get("/jobs", controller.listJobs);
router.get("/jobs/:id/status", controller.getJobStatus);
router.get("/jobs/:id/logs", controller.getLogs);
router.get("/jobs/:id", controller.getJob);

module.exports = router;
