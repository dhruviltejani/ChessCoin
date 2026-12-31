-- Up Migration
-- Phase 12: Direct Messaging & Conversations

CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind VARCHAR(20) NOT NULL DEFAULT 'direct',
    direct_key VARCHAR(120),
    title VARCHAR(100),
    last_message_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_conversations_kind CHECK (kind IN ('direct', 'club'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_direct_key
    ON conversations (direct_key)
    WHERE direct_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_last_message
    ON conversations (COALESCE(last_message_at, created_at) DESC, id DESC);

CREATE TABLE IF NOT EXISTS conversation_participants (
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    is_muted BOOLEAN NOT NULL DEFAULT false,
    marked_unread BOOLEAN NOT NULL DEFAULT false,
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user
    ON conversation_participants (user_id, is_archived, conversation_id);

CREATE TABLE IF NOT EXISTS direct_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL DEFAULT 'text',
    body TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_direct_messages_kind CHECK (kind IN ('text', 'challenge', 'system')),
    CONSTRAINT chk_direct_messages_body_nonempty CHECK (char_length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_direct_messages_conv_created
    ON direct_messages (conversation_id, created_at ASC, id ASC);

-- Down Migration
DROP INDEX IF EXISTS idx_direct_messages_conv_created;
DROP TABLE IF EXISTS direct_messages;
DROP INDEX IF EXISTS idx_conv_participants_user;
DROP TABLE IF EXISTS conversation_participants;
DROP INDEX IF EXISTS idx_conversations_last_message;
DROP INDEX IF EXISTS uq_conversations_direct_key;
DROP TABLE IF EXISTS conversations;
