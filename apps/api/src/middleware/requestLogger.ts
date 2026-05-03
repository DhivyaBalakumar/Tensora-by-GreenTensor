import pinoHttp from "pino-http";

import { logger } from "../lib/logger.js";

export const requestLogger = pinoHttp({
  logger,
  // Assign a request ID to every incoming request
  genReqId(req, res) {
    const existingId = req.headers["x-request-id"];
    if (existingId) return existingId as string;
    const id = crypto.randomUUID();
    res.setHeader("x-request-id", id);
    return id;
  },
  // Customize log level per status code
  customLogLevel(_req, res, err) {
    if (err ?? res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  // Serialize request/response fields
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.remoteAddress,
        userAgent: req.headers["user-agent"],
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
  // Redact sensitive headers
  redact: ["req.headers.authorization", "req.headers.cookie"],
});
