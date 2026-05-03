/**
 * S3 storage utilities — upload files and generate presigned URLs.
 * Supports local MinIO via S3_ENDPOINT env var.
 */

import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl as awsGetSignedUrl } from "@aws-sdk/s3-request-presigner";

import { env } from "../config/env.js";
import { logger } from "./logger.js";

// ─────────────────────────────────────────────
// S3 client singleton
// ─────────────────────────────────────────────

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    const config: ConstructorParameters<typeof S3Client>[0] = {
      region: env.S3_REGION,
    };

    if (env.S3_ENDPOINT) {
      config.endpoint = env.S3_ENDPOINT;
      config.forcePathStyle = true; // required for MinIO
    }

    if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
      config.credentials = {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      };
    }

    s3Client = new S3Client(config);
  }
  return s3Client;
}

// ─────────────────────────────────────────────
// Upload
// ─────────────────────────────────────────────

/**
 * Upload a buffer to S3 and return the S3 key.
 */
export async function uploadToS3(
  buffer: Buffer,
  key: string,
  contentType: string,
): Promise<string> {
  const client = getS3Client();

  await client.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );

  logger.info({ key, bucket: env.S3_BUCKET, bytes: buffer.length }, "File uploaded to S3");
  return key;
}

// ─────────────────────────────────────────────
// Presigned URL
// ─────────────────────────────────────────────

/**
 * Generate a presigned GET URL for an S3 object.
 */
export async function getSignedUrl(
  key: string,
  expiresInSeconds: number = 3600,
): Promise<string> {
  const client = getS3Client();

  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: key,
  });

  const url = await awsGetSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return url;
}

// ─────────────────────────────────────────────
// Virus scan stub
// ─────────────────────────────────────────────

export interface VirusScanResult {
  clean: boolean;
  threat?: string;
}

/**
 * Stub virus scanner — logs intent and returns clean.
 * Real implementation would call ClamAV or a cloud AV API.
 */
export async function virusScan(_buffer: Buffer): Promise<VirusScanResult> {
  logger.info("virus scan stub — skipping real scan in development");
  return { clean: true };
}
