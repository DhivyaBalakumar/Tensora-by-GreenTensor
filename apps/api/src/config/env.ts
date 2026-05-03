import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),

  // Database
  DATABASE_URL: z.string().url(),

  // Redis
  REDIS_URL: z.string().url(),

  // JWT
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(100),

  // Logging
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  // CORS
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  // Security
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOCKOUT_DURATION_MINUTES: z.coerce.number().int().positive().default(15),
  PASSWORD_RESET_EXPIRY_MINUTES: z.coerce.number().int().positive().default(30),

  // S3 / Object Storage
  S3_BUCKET: z.string().default("tensora-uploads-dev"),
  S3_REGION: z.string().default("us-east-1"),
  S3_ENDPOINT: z.string().optional(),          // for local MinIO
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),

  // File upload limits
  MAX_FILE_SIZE_MB: z.coerce.number().default(100),
  CALENDAR_MAX_FILE_SIZE_MB: z.coerce.number().default(50),

  // OpenAI / LLM
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  OPENAI_CHAT_MODEL: z.string().default("gpt-4o-mini"),
  LLM_MAX_TOKENS: z.coerce.number().default(2000),
  EMBEDDING_DIMENSIONS: z.coerce.number().default(1536),
  RAG_TOP_K: z.coerce.number().default(5),
  GREEN_STUDY_GRID_THRESHOLD: z.coerce.number().default(200), // gCO2e/kWh

  // Electricity Maps API
  ELECTRICITY_MAPS_API_KEY: z.string().optional(),
  ELECTRICITY_MAPS_ZONE: z.string().default("US-CAL-CISO"),

  // Sustainability computation constants
  ENERGY_PER_TOKEN_KWH: z.coerce.number().default(0.0000003),   // ~0.0003 kWh per 1000 tokens
  PUE_FACTOR: z.coerce.number().default(1.2),                    // GreenTensor's PUE
  WATER_USAGE_EFFICIENCY: z.coerce.number().default(0.5),        // liters per kWh
  CARBON_OFFSET_COST_PER_KG: z.coerce.number().default(15.0),   // USD per kg CO2e
  CARBON_CONSCIOUS_THRESHOLD: z.coerce.number().default(0.05),  // gCO2e per session avg
  GREEN_STREAK_SESSIONS: z.coerce.number().default(7),           // consecutive low-carbon sessions for badge
});

function parseEnv() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.format();
    console.error("❌ Invalid environment variables:", JSON.stringify(formatted, null, 2));
    process.exit(1);
  }
  return result.data;
}

export const env = parseEnv();
export type Env = typeof env;
