/**
 * Rolls back the last applied migration.
 * Looks for a corresponding .down.sql file for the migration.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DATABASE_URL = process.env["DATABASE_URL"];
if (!DATABASE_URL) {
  console.error("DATABASE_URL environment variable is required");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function rollback(): Promise<void> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1",
    );

    if (result.rows.length === 0) {
      console.log("No migrations to roll back.");
      return;
    }

    const lastVersion = result.rows[0]!.version;
    const downFile = lastVersion.replace(".sql", ".down.sql");
    const downPath = path.join(__dirname, "migrations", downFile);

    if (!fs.existsSync(downPath)) {
      console.error(`No rollback file found: ${downFile}`);
      process.exit(1);
    }

    const sql = fs.readFileSync(downPath, "utf8");
    console.log(`Rolling back ${lastVersion}...`);

    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("DELETE FROM schema_migrations WHERE version = $1", [lastVersion]);
      await client.query("COMMIT");
      console.log(`✓ Rolled back ${lastVersion}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

rollback().catch((err) => {
  console.error("Rollback failed:", err);
  process.exit(1);
});
