-- Up Migration
-- Phase 5: Tournament Admin Credentials, Tournaments Management & Player Registrations

CREATE TABLE IF NOT EXISTS tournament_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name VARCHAR(50) NOT NULL DEFAULT 'Dhruvil',
    handle VARCHAR(30) NOT NULL DEFAULT 'dhruvil',
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_admins_email_lower
    ON tournament_admins (LOWER(email));

-- Seed dedicated Tournament Admin credential
INSERT INTO tournament_admins (id, display_name, handle, email, password_hash)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'Dhruvil',
    'dhruvil',
    'tejanidhruvil27@gmail.com',
    '$2b$10$bEaqK/0uKoZZ.FL.5N.xSO8uV1ZbWIJlUar5cX7eqwfo7HHL1ot76'
)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS tournaments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    format VARCHAR(40) NOT NULL DEFAULT 'Swiss System',
    time_control VARCHAR(20) NOT NULL DEFAULT '3+2',
    time_class VARCHAR(20) NOT NULL DEFAULT 'blitz',
    starts_at TIMESTAMPTZ NOT NULL,
    entry_fee INTEGER NOT NULL DEFAULT 0,
    prize_pool INTEGER NOT NULL DEFAULT 0,
    max_players INTEGER NOT NULL DEFAULT 128,
    registered_players INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'upcoming',
    created_by_admin_id UUID REFERENCES tournament_admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_tournaments_format CHECK (format IN ('Swiss System', 'Arena', 'Single Elimination', 'Round Robin')),
    CONSTRAINT chk_tournaments_time_class CHECK (time_class IN ('bullet', 'blitz', 'rapid', 'classical')),
    CONSTRAINT chk_tournaments_status CHECK (status IN ('upcoming', 'live', 'completed', 'cancelled')),
    CONSTRAINT chk_tournaments_entry_fee CHECK (entry_fee >= 0),
    CONSTRAINT chk_tournaments_prize_pool CHECK (prize_pool >= 0),
    CONSTRAINT chk_tournaments_max_players CHECK (max_players >= 2 AND max_players <= 10000),
    CONSTRAINT chk_tournaments_registered_players CHECK (registered_players >= 0)
);

CREATE INDEX IF NOT EXISTS idx_tournaments_starts_at ON tournaments (starts_at ASC);
CREATE INDEX IF NOT EXISTS idx_tournaments_status_starts ON tournaments (status, starts_at ASC);

-- Seed initial tournaments matching the Tournament Admin Manage table
INSERT INTO tournaments (
    id,
    name,
    format,
    time_control,
    time_class,
    starts_at,
    entry_fee,
    prize_pool,
    max_players,
    registered_players,
    status,
    created_by_admin_id
)
VALUES
    (
        '10000000-0000-4000-8000-000000000001',
        'Mumbai Midnight Blitz Open',
        'Swiss System',
        '3+2',
        'blitz',
        CURRENT_TIMESTAMP + INTERVAL '2 hours',
        499,
        50000,
        128,
        118,
        'live',
        '00000000-0000-4000-8000-000000000001'
    ),
    (
        '10000000-0000-4000-8000-000000000002',
        'Grandmaster Rapid Arena IV',
        'Arena',
        '10+5',
        'rapid',
        CURRENT_TIMESTAMP + INTERVAL '4 hours',
        999,
        125000,
        64,
        64,
        'live',
        '00000000-0000-4000-8000-000000000001'
    ),
    (
        '10000000-0000-4000-8000-000000000003',
        'Weekend Grandmaster Blitz V',
        'Swiss System',
        '5+0',
        'blitz',
        CURRENT_TIMESTAMP + INTERVAL '1 day',
        599,
        75000,
        128,
        92,
        'upcoming',
        '00000000-0000-4000-8000-000000000001'
    ),
    (
        '10000000-0000-4000-8000-000000000004',
        'Bullet Hyper-Speed Cup',
        'Single Elimination',
        '1+0',
        'bullet',
        CURRENT_TIMESTAMP + INTERVAL '2 days',
        249,
        25000,
        256,
        214,
        'upcoming',
        '00000000-0000-4000-8000-000000000001'
    ),
    (
        '10000000-0000-4000-8000-000000000005',
        'Classical Masters Invitational',
        'Round Robin',
        '30+15',
        'classical',
        CURRENT_TIMESTAMP + INTERVAL '3 days',
        1999,
        250000,
        32,
        28,
        'upcoming',
        '00000000-0000-4000-8000-000000000001'
    )
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS tournament_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_tournament_registrations_pair UNIQUE (tournament_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_registrations_user ON tournament_registrations (user_id);

-- Down Migration
DROP TABLE IF EXISTS tournament_registrations;
DROP TABLE IF EXISTS tournaments;
DROP TABLE IF EXISTS tournament_admins;
