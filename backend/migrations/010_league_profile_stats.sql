-- Up Migration
-- Phase 10: Persist career & calibration Wins / Losses / Draws / Total LP / Streaks on player_league_profiles

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'wins'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN wins INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'losses'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN losses INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'draws'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN draws INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'matches_played'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN matches_played INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'total_lp'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN total_lp INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'win_streak'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN win_streak INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'player_league_profiles' AND column_name = 'best_win_streak'
    ) THEN
        ALTER TABLE player_league_profiles ADD COLUMN best_win_streak INTEGER NOT NULL DEFAULT 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_league_stats_non_negative'
    ) THEN
        ALTER TABLE player_league_profiles
            ADD CONSTRAINT chk_player_league_stats_non_negative CHECK (
                wins >= 0 AND
                losses >= 0 AND
                draws >= 0 AND
                matches_played >= 0 AND
                total_lp >= 0 AND
                win_streak >= 0 AND
                best_win_streak >= 0
            );
    END IF;
END$$;

-- Backfill historical W/L/D, matches played, total LP, and current streak from existing ledger / memberships
UPDATE player_league_profiles plp
SET
    wins = GREATEST(plp.wins, COALESCE(agg.wins, 0)),
    losses = GREATEST(plp.losses, COALESCE(agg.losses, 0)),
    draws = GREATEST(plp.draws, COALESCE(agg.draws, 0)),
    matches_played = GREATEST(plp.matches_played, COALESCE(agg.matches_played, 0)),
    total_lp = GREATEST(plp.total_lp, GREATEST(0, COALESCE(agg.total_lp, 0))),
    win_streak = GREATEST(plp.win_streak, COALESCE(mem.latest_streak, 0)),
    best_win_streak = GREATEST(plp.best_win_streak, COALESCE(mem.max_streak, 0))
FROM (
    SELECT
        user_id,
        COUNT(*) FILTER (WHERE outcome = 'win')::int AS wins,
        COUNT(*) FILTER (WHERE outcome = 'loss')::int AS losses,
        COUNT(*) FILTER (WHERE outcome = 'draw')::int AS draws,
        COUNT(*)::int AS matches_played,
        COALESCE(SUM(lp_delta), 0)::int AS total_lp
    FROM league_lp_ledger
    GROUP BY user_id
) agg
LEFT JOIN (
    SELECT
        user_id,
        (ARRAY_AGG(win_streak ORDER BY updated_at DESC))[1]::int AS latest_streak,
        MAX(win_streak)::int AS max_streak
    FROM league_memberships
    GROUP BY user_id
) mem ON mem.user_id = agg.user_id
WHERE plp.user_id = agg.user_id;

-- Down Migration
ALTER TABLE player_league_profiles
    DROP CONSTRAINT IF EXISTS chk_player_league_stats_non_negative,
    DROP COLUMN IF EXISTS best_win_streak,
    DROP COLUMN IF EXISTS win_streak,
    DROP COLUMN IF EXISTS total_lp,
    DROP COLUMN IF EXISTS matches_played,
    DROP COLUMN IF EXISTS draws,
    DROP COLUMN IF EXISTS losses,
    DROP COLUMN IF EXISTS wins;
