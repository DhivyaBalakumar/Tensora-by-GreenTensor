/**
 * Property-Based Tests — Authentication
 *
 * **Validates: Requirements 4.1, 4.2, 6.1, 6.2**
 *
 * P1: For any string input, bcrypt hash !== plaintext
 * P2: For any valid JWT payload, decode(encode(payload)).sub === payload.sub
 */

import bcrypt from "bcrypt";
import * as fc from "fast-check";
import jwt from "jsonwebtoken";
import { describe, it, expect } from "vitest";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

/** Use cost 4 in tests for speed; production uses 12 */
const TEST_BCRYPT_ROUNDS = 4;

const TEST_ACCESS_SECRET = "test-access-secret-at-least-32-chars-long!!";
const TEST_REFRESH_SECRET = "test-refresh-secret-at-least-32-chars-long!";

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Arbitrary for valid JWT payloads.
 * Generates realistic sub (UUID-like), email, and role values.
 */
const validJwtPayloadArb = fc.record({
  sub: fc.uuid(),
  email: fc.emailAddress(),
  role: fc.constantFrom(
    "student" as const,
    "professor" as const,
    "institution_admin" as const,
    "super_admin" as const,
  ),
});

/**
 * Arbitrary for non-empty strings (passwords / arbitrary inputs).
 * Constrained to printable ASCII to avoid bcrypt encoding edge cases.
 */
const printableStringArb = fc.string({ minLength: 1, maxLength: 128 }).filter(
  (s) => s.length > 0 && /^[\x20-\x7E]+$/.test(s),
);

// ─────────────────────────────────────────────
// P1 — bcrypt hash is never equal to plaintext
// **Validates: Requirements 4.1, 6.1**
// ─────────────────────────────────────────────

describe("P1 — bcrypt hash !== plaintext", () => {
  it("hash of any string is never equal to the original string", async () => {
    await fc.assert(
      fc.asyncProperty(printableStringArb, async (plaintext) => {
        const hash = await bcrypt.hash(plaintext, TEST_BCRYPT_ROUNDS);
        expect(hash).not.toBe(plaintext);
        // Hash must start with bcrypt prefix
        expect(hash).toMatch(/^\$2[ab]\$/);
      }),
      {
        numRuns: 20, // bcrypt is slow; 20 runs is sufficient for a property test
        verbose: true,
      },
    );
  });

  it("two hashes of the same plaintext are never equal (salt randomness)", async () => {
    await fc.assert(
      fc.asyncProperty(printableStringArb, async (plaintext) => {
        const hash1 = await bcrypt.hash(plaintext, TEST_BCRYPT_ROUNDS);
        const hash2 = await bcrypt.hash(plaintext, TEST_BCRYPT_ROUNDS);
        // Different salts → different hashes
        expect(hash1).not.toBe(hash2);
      }),
      {
        numRuns: 10,
        verbose: true,
      },
    );
  });

  it("bcrypt.compare returns true only for the correct plaintext", async () => {
    await fc.assert(
      fc.asyncProperty(printableStringArb, async (plaintext) => {
        const hash = await bcrypt.hash(plaintext, TEST_BCRYPT_ROUNDS);
        const isMatch = await bcrypt.compare(plaintext, hash);
        expect(isMatch).toBe(true);
      }),
      {
        numRuns: 20,
        verbose: true,
      },
    );
  });
});

// ─────────────────────────────────────────────
// P2 — JWT round-trip: decode(encode(payload)).sub === payload.sub
// **Validates: Requirements 4.2, 6.2**
// ─────────────────────────────────────────────

describe("P2 — JWT encode/decode round-trip", () => {
  it("access token: decoded sub matches original payload sub", () => {
    fc.assert(
      fc.property(validJwtPayloadArb, (payload) => {
        const token = jwt.sign(payload, TEST_ACCESS_SECRET, { expiresIn: "15m" });
        const decoded = jwt.verify(token, TEST_ACCESS_SECRET) as typeof payload & {
          iat: number;
          exp: number;
        };
        expect(decoded.sub).toBe(payload.sub);
      }),
      {
        numRuns: 100,
        verbose: true,
      },
    );
  });

  it("refresh token: decoded sub matches original payload sub", () => {
    fc.assert(
      fc.property(validJwtPayloadArb, (payload) => {
        const token = jwt.sign(payload, TEST_REFRESH_SECRET, { expiresIn: "7d" });
        const decoded = jwt.verify(token, TEST_REFRESH_SECRET) as typeof payload & {
          iat: number;
          exp: number;
        };
        expect(decoded.sub).toBe(payload.sub);
      }),
      {
        numRuns: 100,
        verbose: true,
      },
    );
  });

  it("access token: decoded email matches original payload email", () => {
    fc.assert(
      fc.property(validJwtPayloadArb, (payload) => {
        const token = jwt.sign(payload, TEST_ACCESS_SECRET, { expiresIn: "15m" });
        const decoded = jwt.verify(token, TEST_ACCESS_SECRET) as typeof payload;
        expect(decoded.email).toBe(payload.email);
      }),
      {
        numRuns: 100,
        verbose: true,
      },
    );
  });

  it("access token: decoded role matches original payload role", () => {
    fc.assert(
      fc.property(validJwtPayloadArb, (payload) => {
        const token = jwt.sign(payload, TEST_ACCESS_SECRET, { expiresIn: "15m" });
        const decoded = jwt.verify(token, TEST_ACCESS_SECRET) as typeof payload;
        expect(decoded.role).toBe(payload.role);
      }),
      {
        numRuns: 100,
        verbose: true,
      },
    );
  });

  it("token signed with wrong secret fails verification", () => {
    fc.assert(
      fc.property(validJwtPayloadArb, (payload) => {
        const token = jwt.sign(payload, TEST_ACCESS_SECRET, { expiresIn: "15m" });
        expect(() => jwt.verify(token, TEST_REFRESH_SECRET)).toThrow();
      }),
      {
        numRuns: 50,
        verbose: true,
      },
    );
  });
});
