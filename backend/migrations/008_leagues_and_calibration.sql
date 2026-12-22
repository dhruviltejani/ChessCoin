-- Up Migration
-- Phase 8: 6-Tier Competitive Leagues, 5-Game Calibration, Dedicated League Rating (LR) & LP Ledger

CREATE TABLE IF NOT EXISTS league_tiers (
    id VARCHAR(20) PRIMARY KEY,
    tier_order INTEGER NOT NULL UNIQUE,
    name VARCHAR(40) NOT NULL,
    short_name VARCHAR(20) NOT NULL,
    badge_label VARCHAR(20) NOT NULL,
    min_seed_lr INTEGER NOT NULL,
    max_seed_lr INTEGER,
    min_entry_lr_floor INTEGER NOT NULL DEFAULT 0,
    allow_initial_seed BOOLEAN NOT NULL DEFAULT true,
    cohort_size INTEGER NOT NULL DEFAULT 100,
    promotion_slots INTEGER NOT NULL DEFAULT 25,
    relegation_slots INTEGER NOT NULL DEFAULT 25,
    min_eligible_games INTEGER NOT NULL DEFAULT 5,
    max_eligible_games INTEGER NOT NULL DEFAULT 50,
    accent_color VARCHAR(20) NOT NULL DEFAULT 'cyan',

    CONSTRAINT chk_league_tiers_id CHECK (id IN ('bronze', 'silver', 'gold', 'diamond', 'master', 'grandmaster')),
    CONSTRAINT chk_league_tiers_order CHECK (tier_order >= 1 AND tier_order <= 6),
    CONSTRAINT chk_league_tiers_cohort_size CHECK (cohort_size >= 2)
);

INSERT INTO league_tiers (
    id, tier_order, name, short_name, badge_label,
    min_seed_lr, max_seed_lr, min_entry_lr_floor, allow_initial_seed,
    cohort_size, promotion_slots, relegation_slots, min_eligible_games, max_eligible_games, accent_color
)
VALUES
    ('bronze',      1, 'Bronze League',      'Bronze',      'BRONZE',  0,    949,  0,    true,  100, 30, 0,  5, 50, 'amber'),
    ('silver',      2, 'Silver League',      'Silver',      'SILVER',  950,  1099, 0,    true,  100, 25, 20, 5, 50, 'slate'),
    ('gold',        3, 'Gold League',        'Gold',        'GOLD',    1100, 1249, 0,    true,  100, 25, 25, 5, 50, 'gold'),
    ('diamond',     4, 'Diamond League',     'Diamond',     'DIAMOND', 1250, 1449, 0,    true,  100, 15, 25, 5, 50, 'cyan'),
    ('master',      5, 'Master League',      'Master',      'MASTER',  1450, 1699, 1400, false, 50,  10, 15, 5, 50, 'violet'),
    ('grandmaster', 6, 'Grandmaster League', 'Grandmaster', 'GM APEX', 1700, NULL, 1650, false, 50,  0,  10, 5, 50, 'emerald')
ON CONFLICT (id) DO UPDATE SET
    tier_order = EXCLUDED.tier_order,
    name = EXCLUDED.name,
    short_name = EXCLUDED.short_name,
    badge_label = EXCLUDED.badge_label,
    min_seed_lr = EXCLUDED.min_seed_lr,
    max_seed_lr = EXCLUDED.max_seed_lr,
    min_entry_lr_floor = EXCLUDED.min_entry_lr_floor,
    allow_initial_seed = EXCLUDED.allow_initial_seed,
    cohort_size = EXCLUDED.cohort_size,
    promotion_slots = EXCLUDED.promotion_slots,
    relegation_slots = EXCLUDED.relegation_slots,
    min_eligible_games = EXCLUDED.min_eligible_games,
    max_eligible_games = EXCLUDED.max_eligible_games,
    accent_color = EXCLUDED.accent_color;

CREATE TABLE IF NOT EXISTS league_seasons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    season_number INTEGER NOT NULL UNIQUE,
    label VARCHAR(40) NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_league_seasons_status CHECK (status IN ('active', 'settling', 'completed')),
    CONSTRAINT chk_league_seasons_window CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_league_seasons_status_ends
    ON league_seasons (status, ends_at DESC);

-- Persistent calibration & dedicated Glicko-style League Rating (LR) profile per user
CREATE TABLE IF NOT EXISTS player_league_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    tier_id VARCHAR(20) REFERENCES league_tiers(id) ON DELETE SET NULL,
    calibrated BOOLEAN NOT NULL DEFAULT false,
    league_rating INTEGER NOT NULL DEFAULT 1000,
    rating_deviation INTEGER NOT NULL DEFAULT 220,
    placement_games_required INTEGER NOT NULL DEFAULT 5,
    placement_games_played INTEGER NOT NULL DEFAULT 0,
    calibrated_lr INTEGER,
    calibrated_at TIMESTAMPTZ,
    peak_tier_id VARCHAR(20) REFERENCES league_tiers(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_player_league_placement_counts CHECK (
        placement_games_required >= 1 AND placement_games_played >= 0
    ),
    CONSTRAINT chk_player_league_rating_bounds CHECK (
        league_rating >= 100 AND rating_deviation >= 50 AND rating_deviation <= 350
    )
);

CREATE INDEX IF NOT EXISTS idx_player_league_profiles_tier
    ON player_league_profiles (tier_id)
    WHERE calibrated = true;

-- Weekly cohorts (up to cohort_size active players per tier cohort)
CREATE TABLE IF NOT EXISTS league_cohorts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    season_id UUID NOT NULL REFERENCES league_seasons(id) ON DELETE CASCADE,
    tier_id VARCHAR(20) NOT NULL REFERENCES league_tiers(id) ON DELETE RESTRICT,
    cohort_index INTEGER NOT NULL,
    cohort_name VARCHAR(40) NOT NULL,
    max_players INTEGER NOT NULL,
    member_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_league_cohorts_season_tier_idx UNIQUE (season_id, tier_id, cohort_index),
    CONSTRAINT chk_league_cohorts_capacity CHECK (max_players >= 2 AND member_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_league_cohorts_open
    ON league_cohorts (season_id, tier_id, cohort_index ASC)
    WHERE member_count < max_players;

-- Active weekly membership & LP accumulation per user per season
CREATE TABLE IF NOT EXISTS league_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    season_id UUID NOT NULL REFERENCES league_seasons(id) ON DELETE CASCADE,
    cohort_id UUID NOT NULL REFERENCES league_cohorts(id) ON DELETE CASCADE,
    tier_id VARCHAR(20) NOT NULL REFERENCES league_tiers(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lp INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    eligible_games INTEGER NOT NULL DEFAULT 0,
    win_streak INTEGER NOT NULL DEFAULT 0,
    starting_lr INTEGER NOT NULL DEFAULT 1000,
    current_lr INTEGER NOT NULL DEFAULT 1000,
    rank_snapshot INTEGER,
    prev_rank_snapshot INTEGER,
    final_status VARCHAR(20),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_league_memberships_season_user UNIQUE (season_id, user_id),
    CONSTRAINT chk_league_memberships_lp CHECK (lp >= 0),
    CONSTRAINT chk_league_memberships_final_status CHECK (
        final_status IS NULL OR final_status IN ('promoted', 'safe', 'relegated', 'crown')
    )
);

CREATE INDEX IF NOT EXISTS idx_league_memberships_cohort_standings
    ON league_memberships (cohort_id, lp DESC, current_lr DESC, wins DESC, joined_at ASC);

CREATE INDEX IF NOT EXISTS idx_league_memberships_user_recent
    ON league_memberships (user_id, joined_at DESC);

-- Idempotent append-only LR + LP ledger per completed league match (separate from chess ELO rating_history)
CREATE TABLE IF NOT EXISTS league_lp_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    season_id UUID REFERENCES league_seasons(id) ON DELETE SET NULL,
    cohort_id UUID REFERENCES league_cohorts(id) ON DELETE SET NULL,
    event_kind VARCHAR(20) NOT NULL,
    time_class VARCHAR(20) NOT NULL,
    outcome VARCHAR(10) NOT NULL,
    lp_delta INTEGER NOT NULL DEFAULT 0,
    lp_after INTEGER NOT NULL DEFAULT 0,
    lr_before INTEGER NOT NULL DEFAULT 1000,
    lr_after INTEGER NOT NULL DEFAULT 1000,
    lr_delta INTEGER NOT NULL DEFAULT 0,
    opponent_lr INTEGER NOT NULL DEFAULT 1000,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_league_lp_ledger_game_user UNIQUE (game_id, user_id),
    CONSTRAINT chk_league_lp_ledger_kind CHECK (event_kind IN ('placement', 'league_match', 'bonus')),
    CONSTRAINT chk_league_lp_ledger_outcome CHECK (outcome IN ('win', 'loss', 'draw'))
);

CREATE INDEX IF NOT EXISTS idx_league_lp_ledger_user_created
    ON league_lp_ledger (user_id, created_at DESC);

-- Immutable end-of-season audit snapshots per cohort
CREATE TABLE IF NOT EXISTS league_standings_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    season_id UUID NOT NULL REFERENCES league_seasons(id) ON DELETE CASCADE,
    cohort_id UUID NOT NULL REFERENCES league_cohorts(id) ON DELETE CASCADE,
    tier_id VARCHAR(20) NOT NULL REFERENCES league_tiers(id) ON DELETE RESTRICT,
    ranked_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_league_standings_snapshot UNIQUE (season_id, cohort_id)
);

-- Seed initial weekly Season 1 covering current UTC week
INSERT INTO league_seasons (season_number, label, starts_at, ends_at, status)
SELECT
    1,
    'Season 1',
    date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
    (date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '7 days') AT TIME ZONE 'UTC',
    'active'
WHERE NOT EXISTS (SELECT 1 FROM league_seasons);

-- Down Migration
DROP TABLE IF EXISTS league_standings_snapshots;
DROP TABLE IF EXISTS league_lp_ledger;
DROP TABLE IF EXISTS league_memberships;
DROP TABLE IF EXISTS league_cohorts;
DROP TABLE IF EXISTS player_league_profiles;
DROP TABLE IF EXISTS league_seasons;
DROP TABLE IF EXISTS league_tiers;
