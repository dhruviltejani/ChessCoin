import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import { runner as nodePgMigrateRunner } from "node-pg-migrate";
import { pool } from "../config/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");
export const MIGRATIONS_TABLE = "pgmigrations";
export const MIGRATIONS_SCHEMA = "public";
const MIGRATION_FILE_PATTERN = /^\d+_.*\.(sql|ts|js|mts|mjs|cts|cjs)$/i;

export interface MigrationRunOptions {
  dryRun?: boolean;
  count?: number;
  file?: string;
  verbose?: boolean;
  fake?: boolean;
}

export interface MigrationStatusEntry {
  name: string;
  filename: string;
  status: "applied" | "pending";
  runOn: string | null;
}

export interface MigrationStatusReport {
  migrationsDir: string;
  targetHost: string;
  entries: MigrationStatusEntry[];
  untrackedApplied: Array<{ name: string; runOn: string }>;
}

function isLocalConnectionUrl(url: string): boolean {
  return /localhost|127\.0\.0\.1/.test(url);
}

/**
 * Prefer DIRECT_DATABASE_URL (Neon unpooled endpoint) for DDL & advisory locks,
 * falling back to DATABASE_URL when not set.
 */
function resolveMigrationConnectionString(): string | null {
  return (
    process.env.DIRECT_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    null
  );
}

async function withMigrationClient<T>(fn: (client: pg.ClientBase) => Promise<T>): Promise<T> {
  const directUrl = process.env.DIRECT_DATABASE_URL?.trim();
  if (directUrl) {
    const client = new pg.Client({
      connectionString: directUrl,
      ssl: isLocalConnectionUrl(directUrl) ? undefined : { rejectUnauthorized: false },
    });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  }

  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/**
 * Reconcile any legacy `schema_migrations` records (from the pre-node-pg-migrate runner)
 * into `pgmigrations` so existing local and Neon databases upgrade seamlessly without
 * re-running already-applied SQL files.
 */
export async function reconcileLegacyMigrations(client: pg.ClientBase): Promise<string[]> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      run_on TIMESTAMP NOT NULL
    );
  `);

  const legacyCheck = await client.query<{ reg: string | null }>(
    `SELECT to_regclass('public.schema_migrations')::text AS reg`
  );
  if (!legacyCheck.rows[0]?.reg) {
    return [];
  }

  const [legacyRows, existingRows] = await Promise.all([
    client.query<{ filename: string; applied_at: Date }>(
      `SELECT filename, applied_at FROM public.schema_migrations ORDER BY id ASC`
    ),
    client.query<{ name: string }>(
      `SELECT name FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`
    ),
  ]);

  const recorded = new Set(existingRows.rows.map((r) => r.name));
  const reconciled: string[] = [];

  for (const row of legacyRows.rows) {
    const baseName = row.filename.replace(/\.sql$/i, "");
    const normalizedName = baseName === "init" ? "001_init" : baseName;

    if (!recorded.has(normalizedName)) {
      await client.query(
        `INSERT INTO "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (name, run_on) VALUES ($1, $2)`,
        [normalizedName, row.applied_at]
      );
      recorded.add(normalizedName);
      reconciled.push(normalizedName);
    }
  }

  return reconciled;
}

function createSilentOrConsoleLogger(verbose = false) {
  return {
    debug: verbose ? (msg: string) => console.debug(msg) : undefined,
    info: verbose ? (msg: string) => console.info(msg) : () => undefined,
    warn: (msg: string) => console.warn(msg),
    error: (msg: string) => console.error(msg),
  };
}

/**
 * Run all pending forward (`up`) migrations using node-pg-migrate.
 * Safe for parallel test suites (`advisoryLockMode: "wait"`) and Neon Postgres.
 */
export async function runMigrations(options: MigrationRunOptions = {}): Promise<string[]> {
  return withMigrationClient(async (client) => {
    if (!options.dryRun) {
      await reconcileLegacyMigrations(client);
    }

    const applied = await nodePgMigrateRunner({
      dbClient: client,
      dir: MIGRATIONS_DIR,
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: MIGRATIONS_SCHEMA,
      schema: MIGRATIONS_SCHEMA,
      direction: "up",
      checkOrder: true,
      singleTransaction: true,
      advisoryLockMode: "wait",
      ignorePattern: "\\..*",
      verbose: Boolean(options.verbose),
      dryRun: Boolean(options.dryRun),
      fake: Boolean(options.fake),
      ...(options.count !== undefined ? { count: options.count } : {}),
      ...(options.file ? { file: options.file } : {}),
      logger: createSilentOrConsoleLogger(Boolean(options.verbose)),
    });

    return applied.map((m) => m.name);
  });
}

/**
 * Roll back applied (`down`) migrations using node-pg-migrate.
 */
export async function rollbackMigrations(options: MigrationRunOptions = {}): Promise<string[]> {
  return withMigrationClient(async (client) => {
    if (!options.dryRun) {
      await reconcileLegacyMigrations(client);
    }

    const rolledBack = await nodePgMigrateRunner({
      dbClient: client,
      dir: MIGRATIONS_DIR,
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: MIGRATIONS_SCHEMA,
      schema: MIGRATIONS_SCHEMA,
      direction: "down",
      count: options.count ?? 1,
      checkOrder: true,
      singleTransaction: true,
      advisoryLockMode: "wait",
      ignorePattern: "\\..*",
      verbose: Boolean(options.verbose),
      dryRun: Boolean(options.dryRun),
      fake: Boolean(options.fake),
      ...(options.file ? { file: options.file } : {}),
      logger: createSilentOrConsoleLogger(Boolean(options.verbose)),
    });

    return rolledBack.map((m) => m.name);
  });
}

function getNumericSortKey(filename: string): number {
  const match = filename.match(/^(\d+)/);
  if (!match) return 0;
  const prefix = match[1];
  if (prefix.length === 17) {
    const year = prefix.slice(0, 4);
    const month = prefix.slice(4, 6);
    const day = prefix.slice(6, 8);
    const hours = prefix.slice(8, 10);
    const mins = prefix.slice(10, 12);
    const secs = prefix.slice(12, 14);
    const ms = prefix.slice(14, 17);
    return new Date(`${year}-${month}-${day}T${hours}:${mins}:${secs}.${ms}Z`).valueOf();
  }
  return Number(prefix);
}

/**
 * Inspect applied vs. pending migrations on the target database.
 */
export async function getMigrationStatus(): Promise<MigrationStatusReport> {
  const connStr = resolveMigrationConnectionString();
  let targetHost = `${process.env.DB_HOST || "localhost"}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || "chesscoin_dev"}`;
  if (connStr) {
    try {
      const parsed = new URL(connStr);
      targetHost = `${parsed.host}${parsed.pathname}`;
    } catch {
      targetHost = "configured DATABASE_URL";
    }
  }

  const files = fs.existsSync(MIGRATIONS_DIR)
    ? fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => MIGRATION_FILE_PATTERN.test(f) && !f.startsWith("."))
        .sort((a, b) => {
          const diff = getNumericSortKey(a) - getNumericSortKey(b);
          return diff !== 0 ? diff : a.localeCompare(b);
        })
    : [];

  return withMigrationClient(async (client) => {
    const pgmigCheck = await client.query<{ reg: string | null }>(
      `SELECT to_regclass('public.pgmigrations')::text AS reg`
    );
    const appliedMap = new Map<string, string>();

    if (pgmigCheck.rows[0]?.reg) {
      const res = await client.query<{ name: string; run_on: Date }>(
        `SELECT name, run_on FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" ORDER BY run_on ASC, id ASC`
      );
      for (const row of res.rows) {
        appliedMap.set(row.name, new Date(row.run_on).toISOString());
      }
    }

    // Include legacy schema_migrations in read-only status reporting before first up run
    const legacyCheck = await client.query<{ reg: string | null }>(
      `SELECT to_regclass('public.schema_migrations')::text AS reg`
    );
    if (legacyCheck.rows[0]?.reg) {
      const legacyRes = await client.query<{ filename: string; applied_at: Date }>(
        `SELECT filename, applied_at FROM public.schema_migrations ORDER BY id ASC`
      );
      for (const row of legacyRes.rows) {
        const baseName = row.filename.replace(/\.sql$/i, "");
        const normalized = baseName === "init" ? "001_init" : baseName;
        if (!appliedMap.has(normalized)) {
          appliedMap.set(normalized, `${new Date(row.applied_at).toISOString()} (legacy)`);
        }
      }
    }

    const diskNames = new Set<string>();
    const entries: MigrationStatusEntry[] = files.map((filename) => {
      const name = filename.replace(/\.[^.]+$/, "");
      diskNames.add(name);
      const runOn = appliedMap.get(name) ?? null;
      return {
        name,
        filename,
        status: runOn ? "applied" : "pending",
        runOn,
      };
    });

    const untrackedApplied: Array<{ name: string; runOn: string }> = [];
    for (const [name, runOn] of appliedMap.entries()) {
      if (!diskNames.has(name)) {
        untrackedApplied.push({ name, runOn });
      }
    }

    return {
      migrationsDir: MIGRATIONS_DIR,
      targetHost,
      entries,
      untrackedApplied,
    };
  });
}
