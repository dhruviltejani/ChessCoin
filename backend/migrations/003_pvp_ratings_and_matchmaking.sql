-- Up Migration
-- Phase 3: PvP Clocks, Player Elo Ratings & Rating History

-- Extend games table with live clock/sequence fields
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'base_time_ms') THEN
        ALTER TABLE games ADD COLUMN base_time_ms INTEGER NOT NULL DEFAULT 600000;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'increment_ms') THEN
        ALTER TABLE games ADD COLUMN increment_ms INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'white_clock_ms') THEN
        ALTER TABLE games ADD COLUMN white_clock_ms INTEGER;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'black_clock_ms') THEN
        ALTER TABLE games ADD COLUMN black_clock_ms INTEGER;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'sequence_no') THEN
        ALTER TABLE games ADD COLUMN sequence_no INTEGER NOT NULL DEFAULT 0;
    END IF;
END$$;

CREATE INDEX IF NOT EXISTS idx_games_active_status
    ON games (status, created_at DESC)
    WHERE status IN ('created', 'active');

-- Per-user, per-time-class Elo ratings
CREATE TABLE IF NOT EXISTS player_ratings (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    time_class VARCHAR(20) NOT NULL,
    rating INTEGER NOT NULL DEFAULT 1200,
    games_count INTEGER NOT NULL DEFAULT 0,
    wins_count INTEGER NOT NULL DEFAULT 0,
    losses_count INTEGER NOT NULL DEFAULT 0,
    draws_count INTEGER NOT NULL DEFAULT 0,
    provisional BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (user_id, time_class),
    CONSTRAINT chk_player_ratings_time_class CHECK (time_class IN ('bullet', 'blitz', 'rapid', 'classical'))
);

-- Auditable, idempotent rating deltas per completed rated game
CREATE TABLE IF NOT EXISTS rating_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    time_class VARCHAR(20) NOT NULL,
    old_rating INTEGER NOT NULL,
    new_rating INTEGER NOT NULL,
    delta INTEGER NOT NULL,
    formula_version VARCHAR(20) NOT NULL DEFAULT 'elo_v1',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_rating_history_game_user UNIQUE (game_id, user_id),
    CONSTRAINT chk_rating_history_time_class CHECK (time_class IN ('bullet', 'blitz', 'rapid', 'classical'))
);

CREATE INDEX IF NOT EXISTS idx_rating_history_user_time
    ON rating_history (user_id, time_class, created_at DESC);

-- Down Migration
DROP TABLE IF EXISTS rating_history;
DROP TABLE IF EXISTS player_ratings;
DROP INDEX IF EXISTS idx_games_active_status;
ALTER TABLE games
    DROP COLUMN IF EXISTS sequence_no,
    DROP COLUMN IF EXISTS black_clock_ms,
    DROP COLUMN IF EXISTS white_clock_ms,
    DROP COLUMN IF EXISTS increment_ms,
    DROP COLUMN IF EXISTS base_time_ms;
