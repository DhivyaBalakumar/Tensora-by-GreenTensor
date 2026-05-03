import { Router } from "express";

import { getPool } from "../lib/database.js";
import { getRedisClient } from "../lib/redis.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/health", async (_req, res) => {
  const checks: Record<string, "ok" | "error"> = {
    api: "ok",
    database: "ok",
    redis: "ok",
  };

  // Check database
  try {
    await getPool().query("SELECT 1");
  } catch (err) {
    logger.error({ err }, "Health check: database unreachable");
    checks["database"] = "error";
  }

  // Check Redis
  try {
    await getRedisClient().ping();
  } catch (err) {
    logger.error({ err }, "Health check: Redis unreachable");
    checks["redis"] = "error";
  }

  const allHealthy = Object.values(checks).every((v) => v === "ok");
  res.status(allHealthy ? 200 : 503).json({
    status: allHealthy ? "healthy" : "degraded",
    checks,
    timestamp: new Date().toISOString(),
    version: process.env["npm_package_version"] ?? "unknown",
  });
});

export default router;
