import compression from "compression";
import cors from "cors";
import express from "express";
import helmet from "helmet";

import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { defaultRateLimiter } from "./middleware/rateLimiter.js";
import healthRouter from "./routes/health.js";
import v1Router from "./routes/v1/index.js";

export function createApp() {
  const app = express();

  // ─────────────────────────────────────────────
  // Security headers
  // ─────────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: env.NODE_ENV === "production",
      crossOriginEmbedderPolicy: env.NODE_ENV === "production",
    }),
  );

  // ─────────────────────────────────────────────
  // CORS
  // ─────────────────────────────────────────────
  const allowedOrigins = env.CORS_ORIGINS.split(",").map((o) => o.trim());
  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no origin (e.g., mobile apps, curl)
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS: origin ${origin} not allowed`));
        }
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-ID"],
      exposedHeaders: ["X-Request-ID"],
    }),
  );

  // ─────────────────────────────────────────────
  // Body parsing & compression
  // ─────────────────────────────────────────────
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));
  app.use(compression());

  // ─────────────────────────────────────────────
  // Request logging
  // ─────────────────────────────────────────────
  app.use(requestLogger);

  // ─────────────────────────────────────────────
  // Rate limiting
  // ─────────────────────────────────────────────
  app.use(defaultRateLimiter);

  // ─────────────────────────────────────────────
  // Routes
  // ─────────────────────────────────────────────
  app.use(healthRouter);
  app.use("/api/v1", v1Router);

  // ─────────────────────────────────────────────
  // Error handling (must be last)
  // ─────────────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
