import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { pool } from "../config/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIGRATION_FILE_PATTERN = /^(\d+)_.*\.sql$/;
const MIGRATION_LOCK_KEY = 8842091;

/**
 * Execute all unapplied numbered SQL migrations (e.g., 001_init.sql, 002_games.sql)
 * inside individual transactions under a PostgreSQL advisory lock.
 */
export async function runMigrations(): Promise<string[]> {
  const client = await pool.connect();
  const appliedNow: string[] = [];
  let lockAcquired = false;

  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) UNIQUE NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const appliedRes = await client.query<{ filename: string; checksum: string }>(
      "SELECT filename, checksum FROM schema_migrations"
    );
    const appliedMap = new Map(appliedRes.rows.map((r) => [r.filename, r.checksum]));

    const files = fs
      .readdirSync(__dirname)
      .filter((name) => MIGRATION_FILE_PATTERN.test(name))
      .sort((a, b) => {
        const numA = parseInt(a.match(MIGRATION_FILE_PATTERN)?.[1] || "0", 10);
        const numB = parseInt(b.match(MIGRATION_FILE_PATTERN)?.[1] || "0", 10);
        return numA !== numB ? numA - numB : a.localeCompare(b);
      });

    for (const filename of files) {
      const fullPath = path.join(__dirname, filename);
      const sql = fs.readFileSync(fullPath, "utf-8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");

      const existingChecksum = appliedMap.get(filename);
      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          console.warn(
            `[migrations] Warning: ${filename} checksum changed after it was applied. Skipping re-execution.`
          );
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)",
          [filename, checksum]
        );
        await client.query("COMMIT");
        appliedNow.push(filename);
        console.log(`[migrations] Applied ${filename}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${filename} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return appliedNow;
  } finally {
    if (lockAcquired) {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => undefined);
    }
    client.release();
  }
}
