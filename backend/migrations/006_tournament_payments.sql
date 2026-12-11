-- Up Migration
-- Phase 6: Stripe Tournament Entry Payments & Refunds

CREATE TABLE IF NOT EXISTS tournament_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stripe_session_id VARCHAR(255) NOT NULL UNIQUE,
    stripe_payment_intent_id VARCHAR(255),
    stripe_refund_id VARCHAR(255),
    amount_minor INTEGER NOT NULL,
    currency VARCHAR(10) NOT NULL DEFAULT 'inr',
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    failure_reason TEXT,
    paid_at TIMESTAMPTZ,
    refunded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_tournament_payments_amount CHECK (amount_minor > 0),
    CONSTRAINT chk_tournament_payments_status CHECK (
        status IN ('pending', 'paid', 'failed', 'refunded', 'expired')
    )
);

CREATE INDEX IF NOT EXISTS idx_tournament_payments_tournament_user
    ON tournament_payments (tournament_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_payments_user
    ON tournament_payments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_payments_intent
    ON tournament_payments (stripe_payment_intent_id)
    WHERE stripe_payment_intent_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tournament_payments_active_paid
    ON tournament_payments (tournament_id, user_id)
    WHERE status = 'paid';

ALTER TABLE tournament_registrations
    ADD COLUMN IF NOT EXISTS payment_id UUID REFERENCES tournament_payments(id) ON DELETE SET NULL;

-- Down Migration
ALTER TABLE tournament_registrations DROP COLUMN IF EXISTS payment_id;
DROP INDEX IF EXISTS uq_tournament_payments_active_paid;
DROP INDEX IF EXISTS idx_tournament_payments_intent;
DROP INDEX IF EXISTS idx_tournament_payments_user;
DROP INDEX IF EXISTS idx_tournament_payments_tournament_user;
DROP TABLE IF EXISTS tournament_payments;
