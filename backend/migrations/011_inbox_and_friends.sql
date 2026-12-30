-- Up Migration
-- Phase 11: Friendships & Persistent User Inbox Notifications

CREATE TABLE IF NOT EXISTS friendships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_friendships_not_self CHECK (requester_id <> addressee_id),
    CONSTRAINT chk_friendships_status CHECK (status IN ('pending', 'accepted', 'declined'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_friendships_pair
    ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE INDEX IF NOT EXISTS idx_friendships_addressee_status
    ON friendships (addressee_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS inbox_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category VARCHAR(24) NOT NULL,
    kind VARCHAR(48) NOT NULL,
    title VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_key VARCHAR(120),
    is_read BOOLEAN NOT NULL DEFAULT false,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_inbox_category CHECK (
        category IN ('tournaments', 'leagues', 'friend_requests', 'system')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inbox_user_source_key
    ON inbox_notifications (user_id, source_key)
    WHERE source_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inbox_user_created
    ON inbox_notifications (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_inbox_user_unread
    ON inbox_notifications (user_id, is_read, created_at DESC);

-- Down Migration
DROP INDEX IF EXISTS idx_inbox_user_unread;
DROP INDEX IF EXISTS idx_inbox_user_created;
DROP INDEX IF EXISTS uq_inbox_user_source_key;
DROP TABLE IF EXISTS inbox_notifications;
DROP INDEX IF EXISTS idx_friendships_addressee_status;
DROP INDEX IF EXISTS uq_friendships_pair;
DROP TABLE IF EXISTS friendships;
