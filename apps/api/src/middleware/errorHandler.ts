import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

import { logger } from "../lib/logger.js";

// ─────────────────────────────────────────────
// Typed application error
// ─────────────────────────────────────────────

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    Error.captureStackTrace(this, this.constructor);
  }
}

// ─────────────────────────────────────────────
// Standard error response shape
// ─────────────────────────────────────────────

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

function buildErrorResponse(
  code: string,
  message: string,
  requestId?: string,
  details?: unknown,
): ErrorResponse {
  return {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      ...(requestId ? { requestId } : {}),
    },
  };
}

// ─────────────────────────────────────────────
// 404 handler — must be registered before errorHandler
// ─────────────────────────────────────────────

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json(
    buildErrorResponse(
      "NOT_FOUND",
      `Route ${req.method} ${req.path} not found`,
      req.headers["x-request-id"] as string | undefined,
    ),
  );
}

// ─────────────────────────────────────────────
// Global error handler
// ─────────────────────────────────────────────

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  const requestId = req.headers["x-request-id"] as string | undefined;

  // Zod validation errors
  if (err instanceof ZodError) {
    res.status(422).json(
      buildErrorResponse(
        "VALIDATION_ERROR",
        "Request validation failed",
        requestId,
        err.flatten().fieldErrors,
      ),
    );
    return;
  }

  // Application errors
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId }, "Application error");
    } else {
      logger.warn({ err, requestId }, "Client error");
    }
    res.status(err.statusCode).json(
      buildErrorResponse(err.code, err.message, requestId, err.details),
    );
    return;
  }

  // Unexpected errors
  logger.error({ err, requestId }, "Unhandled error");
  res.status(500).json(
    buildErrorResponse(
      "INTERNAL_SERVER_ERROR",
      "An unexpected error occurred",
      requestId,
    ),
  );
}
