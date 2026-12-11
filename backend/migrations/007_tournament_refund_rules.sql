-- Up Migration
-- Phase 7: Tournament Refund Rules & Time-Windowed Stripe Refunds

CREATE TABLE IF NOT EXISTS tournament_refund_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope VARCHAR(30) NOT NULL UNIQUE DEFAULT 'global',
    full_refund_minutes INTEGER NOT NULL DEFAULT 15,
    half_refund_minutes INTEGER NOT NULL DEFAULT 60,
    updated_by_admin_id UUID REFERENCES tournament_admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_tournament_refund_rules_scope CHECK (scope IN ('global')),
    CONSTRAINT chk_tournament_refund_rules_full_minutes CHECK (full_refund_minutes >= 0),
    CONSTRAINT chk_tournament_refund_rules_half_minutes CHECK (half_refund_minutes >= full_refund_minutes)
);

INSERT INTO tournament_refund_rules (id, scope, full_refund_minutes, half_refund_minutes)
VALUES (
    '20000000-0000-4000-8000-000000000001',
    'global',
    15,
    60
)
ON CONFLICT (scope) DO NOTHING;

ALTER TABLE tournaments
    ADD COLUMN IF NOT EXISTS refund_full_minutes INTEGER,
    ADD COLUMN IF NOT EXISTS refund_half_minutes INTEGER;

ALTER TABLE tournaments
    DROP CONSTRAINT IF EXISTS chk_tournaments_refund_rule_pair;

ALTER TABLE tournaments
    ADD CONSTRAINT chk_tournaments_refund_rule_pair CHECK (
        (refund_full_minutes IS NULL AND refund_half_minutes IS NULL)
        OR (
            refund_full_minutes IS NOT NULL
            AND refund_half_minutes IS NOT NULL
            AND refund_full_minutes >= 0
            AND refund_half_minutes >= refund_full_minutes
        )
    );

ALTER TABLE tournament_payments
    ADD COLUMN IF NOT EXISTS refund_amount_minor INTEGER,
    ADD COLUMN IF NOT EXISTS refund_percentage INTEGER,
    ADD COLUMN IF NOT EXISTS refund_tier VARCHAR(20);

ALTER TABLE tournament_payments
    DROP CONSTRAINT IF EXISTS chk_tournament_payments_status;

ALTER TABLE tournament_payments
    ADD CONSTRAINT chk_tournament_payments_status CHECK (
        status IN ('pending', 'paid', 'failed', 'refunded', 'expired', 'forfeited')
    );

ALTER TABLE tournament_payments
    DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_tier;

ALTER TABLE tournament_payments
    ADD CONSTRAINT chk_tournament_payments_refund_tier CHECK (
        refund_tier IS NULL OR refund_tier IN ('full', 'half', 'none')
    );

ALTER TABLE tournament_payments
    DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_percentage;

ALTER TABLE tournament_payments
    ADD CONSTRAINT chk_tournament_payments_refund_percentage CHECK (
        refund_percentage IS NULL OR refund_percentage IN (0, 50, 100)
    );

ALTER TABLE tournament_payments
    DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_amount;

ALTER TABLE tournament_payments
    ADD CONSTRAINT chk_tournament_payments_refund_amount CHECK (
        refund_amount_minor IS NULL OR (refund_amount_minor >= 0 AND refund_amount_minor <= amount_minor)
    );

-- Down Migration
ALTER TABLE tournament_payments DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_amount;
ALTER TABLE tournament_payments DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_percentage;
ALTER TABLE tournament_payments DROP CONSTRAINT IF EXISTS chk_tournament_payments_refund_tier;
ALTER TABLE tournament_payments DROP CONSTRAINT IF EXISTS chk_tournament_payments_status;
UPDATE tournament_payments SET status = 'expired' WHERE status = 'forfeited';
ALTER TABLE tournament_payments
    ADD CONSTRAINT chk_tournament_payments_status CHECK (
        status IN ('pending', 'paid', 'failed', 'refunded', 'expired')
    );
ALTER TABLE tournament_payments
    DROP COLUMN IF EXISTS refund_tier,
    DROP COLUMN IF EXISTS refund_percentage,
    DROP COLUMN IF EXISTS refund_amount_minor;

ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS chk_tournaments_refund_rule_pair;
ALTER TABLE tournaments
    DROP COLUMN IF EXISTS refund_half_minutes,
    DROP COLUMN IF EXISTS refund_full_minutes;

DROP TABLE IF EXISTS tournament_refund_rules;
