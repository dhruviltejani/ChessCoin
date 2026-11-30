-- Up Migration
-- Phase 1: Games, Read-Optimized Player History, Cached Analysis & Event Log

CREATE TABLE IF NOT EXISTS games (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    white_player_id UUID REFERENCES users(id) ON DELETE SET NULL,
    black_player_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    client_game_key VARCHAR(64),
    bot_id VARCHAR(64),
    mode VARCHAR(20) NOT NULL DEFAULT 'bot',
    rated BOOLEAN NOT NULL DEFAULT false,
    time_control VARCHAR(20) NOT NULL DEFAULT '600+0',
    time_class VARCHAR(20) NOT NULL DEFAULT 'rapid',
    status VARCHAR(20) NOT NULL DEFAULT 'completed',
    result VARCHAR(10) NOT NULL DEFAULT '*',
    termination VARCHAR(32) NOT NULL DEFAULT 'unknown',
    initial_fen TEXT NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    final_fen TEXT,
    tcn TEXT NOT NULL DEFAULT '',
    pgn TEXT,
    move_timestamps_ms INTEGER[] NOT NULL DEFAULT '{}',
    ply_count INTEGER NOT NULL DEFAULT 0,
    white_name VARCHAR(64) NOT NULL DEFAULT 'White',
    black_name VARCHAR(64) NOT NULL DEFAULT 'Black',
    white_rating_before INTEGER,
    white_rating_after INTEGER,
    black_rating_before INTEGER,
    black_rating_after INTEGER,
    white_accuracy NUMERIC(5,2),
    black_accuracy NUMERIC(5,2),
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_games_mode CHECK (mode IN ('bot', 'local', 'pvp', 'league', 'tournament')),
    CONSTRAINT chk_games_time_class CHECK (time_class IN ('bullet', 'blitz', 'rapid', 'classical')),
    CONSTRAINT chk_games_status CHECK (status IN ('created', 'active', 'completed', 'aborted', 'voided')),
    CONSTRAINT chk_games_result CHECK (result IN ('1-0', '0-1', '1/2-1/2', '*'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_games_creator_client_key
    ON games (created_by_user_id, client_game_key)
    WHERE created_by_user_id IS NOT NULL AND client_game_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_games_white_ended_at
    ON games (white_player_id, ended_at DESC)
    WHERE white_player_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_games_black_ended_at
    ON games (black_player_id, ended_at DESC)
    WHERE black_player_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_games_ended_at
    ON games (ended_at DESC)
    WHERE ended_at IS NOT NULL;

-- Read-optimized per-user history index (avoids OR scans across white/black columns)
CREATE TABLE IF NOT EXISTS player_games (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    ended_at TIMESTAMPTZ NOT NULL,
    color CHAR(1) NOT NULL,
    outcome VARCHAR(10) NOT NULL,
    result VARCHAR(10) NOT NULL,
    termination VARCHAR(32) NOT NULL,
    mode VARCHAR(20) NOT NULL,
    rated BOOLEAN NOT NULL DEFAULT false,
    time_control VARCHAR(20) NOT NULL,
    time_class VARCHAR(20) NOT NULL,
    opponent_id UUID REFERENCES users(id) ON DELETE SET NULL,
    opponent_bot_id VARCHAR(64),
    opponent_name VARCHAR(64) NOT NULL,
    opponent_rating INTEGER,
    user_rating_after INTEGER,
    rating_delta INTEGER NOT NULL DEFAULT 0,
    user_accuracy NUMERIC(5,2),
    ply_count INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (user_id, game_id),
    CONSTRAINT chk_player_games_color CHECK (color IN ('w', 'b')),
    CONSTRAINT chk_player_games_outcome CHECK (outcome IN ('win', 'loss', 'draw'))
);

CREATE INDEX IF NOT EXISTS idx_player_games_user_ended
    ON player_games (user_id, ended_at DESC, game_id DESC);

CREATE INDEX IF NOT EXISTS idx_player_games_user_class_ended
    ON player_games (user_id, time_class, ended_at DESC, game_id DESC);

-- Cached Stockfish analysis evaluations per game
CREATE TABLE IF NOT EXISTS game_analysis (
    game_id UUID PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    engine_depth INTEGER NOT NULL DEFAULT 8,
    white_accuracy NUMERIC(5,2),
    black_accuracy NUMERIC(5,2),
    move_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Append-only authoritative game event log (audit/replay for live PvP & disputes)
CREATE TABLE IF NOT EXISTS game_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    sequence_no INTEGER NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    server_timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_game_events_seq UNIQUE (game_id, sequence_no)
);

CREATE INDEX IF NOT EXISTS idx_game_events_game_id ON game_events (game_id);

-- Down Migration
DROP TABLE IF EXISTS game_events;
DROP TABLE IF EXISTS game_analysis;
DROP TABLE IF EXISTS player_games;
DROP TABLE IF EXISTS games;
