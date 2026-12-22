-- Up Migration
-- Phase 9: Idempotent Upgrade from v1 ELO-seeded League Schema to Dedicated League Rating (LR) Schema
-- Ensures databases that already applied the initial 008 migration upgrade cleanly alongside fresh installs.

-- 1. Upgrade league_tiers columns and seed LR brackets
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'min_seed_elo'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'min_seed_lr'
    ) THEN
        ALTER TABLE league_tiers RENAME COLUMN min_seed_elo TO min_seed_lr;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'max_seed_elo'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'max_seed_lr'
    ) THEN
        ALTER TABLE league_tiers RENAME COLUMN max_seed_elo TO max_seed_lr;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'min_entry_elo_floor'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_tiers' AND column_name = 'min_entry_lr_floor'
    ) THEN
        ALTER TABLE league_tiers RENAME COLUMN min_entry_elo_floor TO min_entry_lr_floor;
    END IF;
END$$;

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

-- 2. Upgrade player_league_profiles columns and reset legacy ELO-seeded rows if upgrading from v1
DO $$
DECLARE
    had_calibrated_elo BOOLEAN := false;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'calibrated_elo'
    ) INTO had_calibrated_elo;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'league_rating'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN league_rating INTEGER NOT NULL DEFAULT 1000;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'rating_deviation'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN rating_deviation INTEGER NOT NULL DEFAULT 220;
    END IF;

    IF had_calibrated_elo AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'calibrated_lr'
    ) THEN
        ALTER TABLE player_league_profiles RENAME COLUMN calibrated_elo TO calibrated_lr;
    ELSIF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'calibrated_lr'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN calibrated_lr INTEGER;
    END IF;

    IF had_calibrated_elo THEN
        ALTER TABLE player_league_profiles DROP COLUMN IF EXISTS calibrated_elo;

        -- Reset profiles that were only backfilled from standard PvP ELO before dedicated league matches existed
        DELETE FROM league_memberships m
        WHERE NOT EXISTS (
            SELECT 1
            FROM league_lp_ledger l
            JOIN games g ON g.id = l.game_id
            WHERE l.user_id = m.user_id
              AND g.mode = 'league'
        );

        UPDATE league_cohorts c
        SET member_count = (
            SELECT COUNT(*)::int FROM league_memberships m WHERE m.cohort_id = c.id
        );
        DELETE FROM league_cohorts WHERE member_count = 0;

        UPDATE player_league_profiles plp
        SET tier_id = NULL,
            calibrated = false,
            league_rating = 1000,
            rating_deviation = 220,
            placement_games_played = 0,
            calibrated_lr = NULL,
            calibrated_at = NULL,
            peak_tier_id = NULL,
            updated_at = CURRENT_TIMESTAMP
        WHERE NOT EXISTS (
            SELECT 1
            FROM league_lp_ledger l
            JOIN games g ON g.id = l.game_id
            WHERE l.user_id = plp.user_id
              AND g.mode = 'league'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_league_rating_bounds'
    ) THEN
        ALTER TABLE player_league_profiles
            ADD CONSTRAINT chk_player_league_rating_bounds CHECK (
                league_rating >= 100 AND rating_deviation >= 50 AND rating_deviation <= 350
            );
    END IF;
END$$;

-- 3. Upgrade league_memberships columns and index
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_memberships' AND column_name = 'starting_elo'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_memberships' AND column_name = 'starting_lr'
    ) THEN
        ALTER TABLE league_memberships RENAME COLUMN starting_elo TO starting_lr;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_memberships' AND column_name = 'current_elo'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_memberships' AND column_name = 'current_lr'
    ) THEN
        ALTER TABLE league_memberships RENAME COLUMN current_elo TO current_lr;
    END IF;
END$$;

DROP INDEX IF EXISTS idx_league_memberships_cohort_standings;
CREATE INDEX IF NOT EXISTS idx_league_memberships_cohort_standings
    ON league_memberships (cohort_id, lp DESC, current_lr DESC, wins DESC, joined_at ASC);

-- 4. Upgrade league_lp_ledger columns
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'lr_before'
    ) THEN
        ALTER TABLE league_lp_ledger ADD COLUMN lr_before INTEGER NOT NULL DEFAULT 1000;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'lr_after'
    ) THEN
        ALTER TABLE league_lp_ledger ADD COLUMN lr_after INTEGER NOT NULL DEFAULT 1000;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'lr_delta'
    ) THEN
        ALTER TABLE league_lp_ledger ADD COLUMN lr_delta INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'opponent_lr'
    ) THEN
        ALTER TABLE league_lp_ledger ADD COLUMN opponent_lr INTEGER NOT NULL DEFAULT 1000;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'player_elo'
    ) THEN
        EXECUTE 'UPDATE league_lp_ledger SET lr_before = player_elo, lr_after = player_elo';
        ALTER TABLE league_lp_ledger DROP COLUMN player_elo;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'league_lp_ledger' AND column_name = 'opponent_elo'
    ) THEN
        EXECUTE 'UPDATE league_lp_ledger SET opponent_lr = opponent_elo';
        ALTER TABLE league_lp_ledger DROP COLUMN opponent_elo;
    END IF;
END$$;

-- Down Migration
-- No-op because 008_leagues_and_calibration drops all league tables immediately after 009 rolls back.
SELECT 1;
