-- Up Migration
-- Phase 4: Opening Explorer Read Model, Async Background Jobs, Anti-Cheat Signals & Monthly Archive Partitioning

-- Track which completed games have been indexed into the Opening Explorer read model
ALTER TABLE games ADD COLUMN IF NOT EXISTS indexed_for_explorer BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_games_unindexed_completed
    ON games (ended_at DESC)
    WHERE status = 'completed' AND indexed_for_explorer = false;

-- Read-optimized Opening Explorer position transition table (AGI read model)
CREATE TABLE IF NOT EXISTS opening_position_stats (
    position_key VARCHAR(120) NOT NULL,
    move_uci VARCHAR(6) NOT NULL,
    move_san VARCHAR(16) NOT NULL,
    next_position_key VARCHAR(120) NOT NULL,
    white_wins INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    black_wins INTEGER NOT NULL DEFAULT 0,
    total_games INTEGER NOT NULL DEFAULT 0,
    avg_rating_sum BIGINT NOT NULL DEFAULT 0,
    avg_rating_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (position_key, move_uci)
);

CREATE INDEX IF NOT EXISTS idx_opening_position_stats_lookup
    ON opening_position_stats (position_key, total_games DESC);

-- Durable background job tracking & audit log (supports BullMQ/Redis or local fallback worker)
CREATE TABLE IF NOT EXISTS background_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_type VARCHAR(40) NOT NULL,
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,

    CONSTRAINT uq_background_jobs_type_game UNIQUE (job_type, game_id),
    CONSTRAINT chk_background_jobs_status CHECK (status IN ('queued', 'processing', 'completed', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_background_jobs_status
    ON background_jobs (status, created_at DESC);

-- Foundational automated timing & behavioral anti-cheat signals (Spec Section 15.1)
CREATE TABLE IF NOT EXISTS anti_cheat_signals (
    game_id UUID PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    white_avg_move_ms INTEGER,
    black_avg_move_ms INTEGER,
    white_timing_cv NUMERIC(8,4),
    black_timing_cv NUMERIC(8,4),
    flagged_suspicious BOOLEAN NOT NULL DEFAULT false,
    flag_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Partitioned cold archive table (Chess.com-style monthly range partitioning)
CREATE TABLE IF NOT EXISTS games_cold_archive (
    game_id UUID NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    mode VARCHAR(20) NOT NULL,
    result VARCHAR(10) NOT NULL,
    tcn TEXT NOT NULL,
    pgn TEXT,
    move_timestamps_ms INTEGER[] NOT NULL DEFAULT '{}',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (game_id, ended_at)
) PARTITION BY RANGE (ended_at);

CREATE TABLE IF NOT EXISTS games_cold_archive_default
    PARTITION OF games_cold_archive DEFAULT;

-- Helper to pre-provision monthly partitions safely
CREATE OR REPLACE FUNCTION ensure_monthly_archive_partition(target_ts TIMESTAMPTZ)
RETURNS TEXT AS $$
DECLARE
    month_start TIMESTAMPTZ := date_trunc('month', target_ts AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    month_end TIMESTAMPTZ := month_start + INTERVAL '1 month';
    part_name TEXT := 'games_cold_archive_' || to_char(month_start AT TIME ZONE 'UTC', 'YYYY_MM');
BEGIN
    IF to_regclass(part_name) IS NULL THEN
        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS %I PARTITION OF games_cold_archive FOR VALUES FROM (%L) TO (%L)',
            part_name,
            month_start,
            month_end
        );
    END IF;
    RETURN part_name;
END;
$$ LANGUAGE plpgsql;

SELECT ensure_monthly_archive_partition(CURRENT_TIMESTAMP);

-- Down Migration
DROP FUNCTION IF EXISTS ensure_monthly_archive_partition(TIMESTAMPTZ);
DROP TABLE IF EXISTS games_cold_archive CASCADE;
DROP TABLE IF EXISTS anti_cheat_signals;
DROP TABLE IF EXISTS background_jobs;
DROP TABLE IF EXISTS opening_position_stats;
DROP INDEX IF EXISTS idx_games_unindexed_completed;
ALTER TABLE games DROP COLUMN IF EXISTS indexed_for_explorer;
