import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { runner as nodePgMigrateRunner } from "node-pg-migrate";
import { pool } from "../config/db.js";
import {
  MIGRATIONS_DIR,
  MIGRATIONS_SCHEMA,
  MIGRATIONS_TABLE,
  reconcileLegacyMigrations,
} from "./runner.js";

describe("Standardized Database Migrations (node-pg-migrate + legacy reconciliation)", () => {
  const tempDbName = `chesscoin_mig_test_${Date.now()}`;
  let tempDbClient: pg.Client | null = null;

  function buildTempDbUrl(): string {
    const base = process.env.DATABASE_URL?.trim();
    if (base) {
      const parsed = new URL(base);
      parsed.pathname = `/${tempDbName}`;
      return parsed.toString();
    }
    const host = process.env.DB_HOST || "localhost";
    const port = process.env.DB_PORT || "5432";
    const user = process.env.DB_USER || "postgres";
    const password = process.env.DB_PASSWORD || "postgres";
    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${tempDbName}`;
  }

  before(async () => {
    await pool.query(`CREATE DATABASE "${tempDbName}"`);
    tempDbClient = new pg.Client({ connectionString: buildTempDbUrl() });
    await tempDbClient.connect();
  });

  after(async () => {
    if (tempDbClient) {
      await tempDbClient.end().catch(() => undefined);
      tempDbClient = null;
    }
    await pool.query(`DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`).catch(async () => {
      await pool.query(`DROP DATABASE IF EXISTS "${tempDbName}"`);
    });
    await pool.end();
  });

  it("applies all migrations up, rolls them down cleanly, and re-applies them on a fresh database", async () => {
    assert.ok(tempDbClient);

    const silentLogger = {
      info: () => undefined,
      warn: () => undefined,
      error: (msg: string) => console.error(msg),
    };

    const upResult = await nodePgMigrateRunner({
      dbClient: tempDbClient,
      dir: MIGRATIONS_DIR,
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: MIGRATIONS_SCHEMA,
      schema: MIGRATIONS_SCHEMA,
      direction: "up",
      checkOrder: true,
      singleTransaction: true,
      advisoryLockMode: "wait",
      ignorePattern: "\\..*",
      logger: silentLogger,
    });

    assert.deepEqual(
      upResult.map((m) => m.name),
      [
        "001_init",
        "002_games_and_history",
        "003_pvp_ratings_and_matchmaking",
        "004_explorer_and_async_jobs",
        "005_tournaments",
        "006_tournament_payments",
        "007_tournament_refund_rules",
        "008_leagues_and_calibration",
        "009_league_rating_system",
        "010_league_profile_stats",
        "011_inbox_and_friends",
      ]
    );

    // Verify core tables exist
    const tablesRes = await tempDbClient.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const tables = new Set(tablesRes.rows.map((r) => r.tablename));
    for (const expected of [
      "users",
      "password_resets",
      "games",
      "player_games",
      "game_analysis",
      "game_events",
      "player_ratings",
      "rating_history",
      "opening_position_stats",
      "background_jobs",
      "anti_cheat_signals",
      "games_cold_archive",
      "tournament_admins",
      "tournaments",
      "tournament_registrations",
      "tournament_payments",
      "tournament_refund_rules",
      "league_tiers",
      "league_seasons",
      "player_league_profiles",
      "league_cohorts",
      "league_memberships",
      "league_lp_ledger",
      "league_standings_snapshots",
      "friendships",
      "inbox_notifications",
      "pgmigrations",
    ]) {
      assert.ok(tables.has(expected), `Expected table ${expected} to exist after up migrations`);
    }

    const seededTournaments = await tempDbClient.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM tournaments"
    );
    assert.equal(seededTournaments.rows[0]?.count, "5");

    const seededTiers = await tempDbClient.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM league_tiers"
    );
    assert.equal(seededTiers.rows[0]?.count, "6");

    // Roll back all migrations cleanly
    const downResult = await nodePgMigrateRunner({
      dbClient: tempDbClient,
      dir: MIGRATIONS_DIR,
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: MIGRATIONS_SCHEMA,
      schema: MIGRATIONS_SCHEMA,
      direction: "down",
      count: 11,
      checkOrder: true,
      singleTransaction: true,
      advisoryLockMode: "wait",
      ignorePattern: "\\..*",
      logger: silentLogger,
    });

    assert.deepEqual(
      downResult.map((m) => m.name),
      [
        "011_inbox_and_friends",
        "010_league_profile_stats",
        "009_league_rating_system",
        "008_leagues_and_calibration",
        "007_tournament_refund_rules",
        "006_tournament_payments",
        "005_tournaments",
        "004_explorer_and_async_jobs",
        "003_pvp_ratings_and_matchmaking",
        "002_games_and_history",
        "001_init",
      ]
    );

    const remainingTablesRes = await tempDbClient.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const remaining = new Set(remainingTablesRes.rows.map((r) => r.tablename));
    assert.equal(remaining.has("users"), false);
    assert.equal(remaining.has("games"), false);
    assert.equal(remaining.has("tournaments"), false);
    assert.equal(remaining.has("tournament_admins"), false);
    assert.equal(remaining.has("tournament_payments"), false);
    assert.equal(remaining.has("tournament_refund_rules"), false);
    assert.equal(remaining.has("league_tiers"), false);
    assert.equal(remaining.has("league_memberships"), false);
    assert.equal(remaining.has("friendships"), false);
    assert.equal(remaining.has("inbox_notifications"), false);
    assert.equal(remaining.has("pgmigrations"), true);

    // Re-apply all up migrations to verify idempotent round-trip
    const reapplyResult = await nodePgMigrateRunner({
      dbClient: tempDbClient,
      dir: MIGRATIONS_DIR,
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: MIGRATIONS_SCHEMA,
      schema: MIGRATIONS_SCHEMA,
      direction: "up",
      checkOrder: true,
      singleTransaction: true,
      advisoryLockMode: "wait",
      ignorePattern: "\\..*",
      logger: silentLogger,
    });
    assert.equal(reapplyResult.length, 11);
  });

  it("reconciles legacy schema_migrations rows into pgmigrations without duplicate execution", async () => {
    assert.ok(tempDbClient);

    await tempDbClient.query(`DELETE FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`);
    await tempDbClient.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) UNIQUE NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await tempDbClient.query(`
      INSERT INTO public.schema_migrations (filename, checksum)
      VALUES
        ('001_init.sql', 'abc'),
        ('002_games_and_history.sql', 'def'),
        ('003_pvp_ratings_and_matchmaking.sql', 'ghi'),
        ('004_explorer_and_async_jobs.sql', 'jkl')
      ON CONFLICT (filename) DO NOTHING;
    `);

    const reconciled = await reconcileLegacyMigrations(tempDbClient);
    assert.deepEqual(reconciled, [
      "001_init",
      "002_games_and_history",
      "003_pvp_ratings_and_matchmaking",
      "004_explorer_and_async_jobs",
    ]);

    const secondPass = await reconcileLegacyMigrations(tempDbClient);
    assert.deepEqual(secondPass, []);
  });
});
