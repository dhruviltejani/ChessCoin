<div align="center">

# ♟️ ChessCoin

**A full-stack real-time chess platform featuring live PvP matchmaking, Stockfish 19 AI bots & move analysis, seasonal Glicko-style leagues, Stripe-powered tournaments, an opening explorer, and social play.**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://expressjs.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-Realtime-010101?style=for-the-badge&logo=socketdotio&logoColor=white)](https://socket.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7_&_BullMQ-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)
[![Stripe](https://img.shields.io/badge/Stripe-Checkout-635BFF?style=for-the-badge&logo=stripe&logoColor=white)](https://stripe.com/)

<p>
  <a href="#-key-features">Features</a> •
  <a href="#-screenshots">Screenshots</a> •
  <a href="#-tech-stack">Tech Stack</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-getting-started">Getting Started</a> •
  <a href="#-api-endpoints">API Overview</a>
</p>

<img src="./ChessCoin/Home%20Page.png" alt="ChessCoin Dashboard" width="100%" />

</div>

---

## ✨ Key Features

### ⚡ Real-Time PvP & Matchmaking
- **Socket.IO Live Engine**: Low-latency WebSocket gameplay with server-authoritative clocks, lag compensation pings, draw offers, resignations, timeout verification, and seamless game reconnection.
- **12 Time Controls Across 4 Categories**:
  - **Bullet**: `1+0`, `1+1`, `2+1`
  - **Blitz**: `3+0`, `3+2`, `5+0`
  - **Rapid**: `10+0`, `10+5`, `15+10`
  - **Classical**: `30+0`, `45+45`, `60+0`
- **Direct Challenges & Separate Elo**: Create open challenge links with preferred color (`white`, `black`, `random`), queue for rated/unrated matchmaking, and track independent Elo ratings per time class.

### 🤖 Stockfish 19 Bots & Post-Game Analysis
- **4 Distinct Bot Personalities** powered by **Stockfish 19** (with minimax fallback, custom MultiPV candidate weights, opening preferences, and personality dialogue):
  | Bot | Rating | Tier | Style |
  | :--- | :---: | :--- | :--- |
  | **IShowSpeed** | `450` | Beginner | *Chaos Streamer* — wild queen rushes & high-chaos play |
  | **Samay Raina** | `1250` | Intermediate | *Comedian Tactician* — sharp tactical traps & banter |
  | **GothamChess** | `2350` | Advanced | *IM Levy Rozman* — principled positional & tactical play |
  | **Gukesh Dommaraju** | `2780` | Master | *GrandMaster* — deep calculation & endgame precision |
- **Interactive Game Replay & Accuracy**: Full move-by-move review with evaluation bar, White/Black accuracy percentages, **Brilliant / Great / Best / Excellent / Book / Inaccuracy / Mistake / Blunder** classifications, compact `chess-tcn` replay encoding, and single-game or bulk PGN export.

### 🏆 Seasonal Leagues & Calibration
- **5-Game Calibration**: New league players complete 5 placement matches to establish their initial **League Rating (LR)** and rating deviation (`RD`).
- **6 Competitive Divisions**: Climb weekly cohorts from **Bronze** → **Silver** → **Gold** → **Diamond** → **Master** → **Grandmaster**.
- **Anti-Grinding & Fair Play Guardrails**: Enforces minimum ply counts, per-opponent seasonal match caps, promotion/relegation cutoffs, and LR entry floors for Master (`1400+`) and Grandmaster (`1650+`) tiers.

### 🎟️ Tournaments, Stripe Payments & Admin Portal
- **Competitive Formats**: Supports **Swiss**, **Knockout**, and **Round Robin** tournaments with real-time lobby and standings updates over Socket.IO.
- **Stripe Checkout & Tiered Refunds**: Paid entry via Stripe Checkout and signed webhook verification (`/api/v1/payments/stripe/webhook`), paired with automated time-based refund previews (**100% / 50% / 0%**).
- **Dedicated Admin Console**: Role-protected routes (`/admin/tournaments/manage`, `/admin/tournaments/create`, `/admin/tournaments/rule`) to create/edit events and configure global or per-tournament refund policies.

### 🧭 Opening Explorer, Archive & Social
- **Opening Explorer**: Query position win/draw/loss statistics, candidate moves, and ECO opening metadata across indexed games, backed by async BullMQ backfill/rebuild jobs.
- **Social Ecosystem**: Player profiles with rating sparklines & achievements, friend search & requests, real-time direct messaging, and a unified notification inbox.
- **Flexible Authentication**: Email/password signup, **Google OAuth 2.0**, and password reset flows via **Mailjet HTTPS API** or **Nodemailer SMTP**.

---

## 📸 Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="./ChessCoin/Play.png" alt="Play & Matchmaking Lobby" />
      <p align="center"><b>Play & Matchmaking Lobby</b></p>
    </td>
    <td width="50%">
      <img src="./ChessCoin/ChessBoard.png" alt="Live ChessBoard" />
      <p align="center"><b>Live Interactive Chessboard</b></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./ChessCoin/Game%20analysis.png" alt="Stockfish Game Analysis" />
      <p align="center"><b>Post-Game Stockfish Analysis & Accuracy</b></p>
    </td>
    <td width="50%">
      <img src="./ChessCoin/League%20List.png" alt="Seasonal Leagues" />
      <p align="center"><b>Seasonal Leagues & Divisions</b></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./ChessCoin/Tournaments%20page.png" alt="Tournaments" />
      <p align="center"><b>Tournaments & Prize Pools</b></p>
    </td>
    <td width="50%">
      <img src="./ChessCoin/Tournament%20Standings.png" alt="Tournament Standings" />
      <p align="center"><b>Tournament Standings</b></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./ChessCoin/My%20profile.png" alt="Player Profile" />
      <p align="center"><b>Player Profile & Rating Trends</b></p>
    </td>
    <td width="50%">
      <img src="./ChessCoin/Messages.png" alt="Direct Messages" />
      <p align="center"><b>Real-Time Direct Messaging</b></p>
    </td>
  </tr>
</table>

<details>
<summary>📂 View More Screens (Auth, Game History, Leaderboard, Friends, Inbox & Admin)</summary>
<br />
<table>
  <tr>
    <td width="50%"><img src="./ChessCoin/Game%20History.png" alt="Game History" /><p align="center">Game History</p></td>
    <td width="50%"><img src="./ChessCoin/LeaderBoard.png" alt="Leaderboard" /><p align="center">Leaderboard</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="./ChessCoin/League%20details.png" alt="League Details" /><p align="center">League Details</p></td>
    <td width="50%"><img src="./ChessCoin/Tournament%20Lobby.png" alt="Tournament Lobby" /><p align="center">Tournament Lobby</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="./ChessCoin/friends.png" alt="Friends" /><p align="center">Friends Directory</p></td>
    <td width="50%"><img src="./ChessCoin/inbox.png" alt="Inbox" /><p align="center">Notifications Inbox</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="./ChessCoin/manage%20tournaments.png" alt="Manage Tournaments Admin" /><p align="center">Admin: Manage Tournaments</p></td>
    <td width="50%"><img src="./ChessCoin/create%20tournaments.png" alt="Create Tournament Admin" /><p align="center">Admin: Create Tournament</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="./ChessCoin/ChessCoin%20%E2%80%94%20Log%20In.png" alt="Sign In" /><p align="center">Sign In</p></td>
    <td width="50%"><img src="./ChessCoin/ChessCoin%20%E2%80%94%20Sign%20Up.png" alt="Sign Up" /><p align="center">Sign Up</p></td>
  </tr>
</table>
</details>

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Radix UI / shadcn, TanStack Query, React Router v7, Recharts, Lucide Icons |
| **Chess & Engine** | `chess.js`, `react-chessboard`, `chess-tcn`, `stockfish` v19 (WASM/lite-single in browser & backend) |
| **Backend** | Node.js, Express 4, TypeScript (`tsx`), Zod validation, JWT (`jsonwebtoken`), `bcryptjs` |
| **Realtime & Jobs** | Socket.IO 4, Redis (`ioredis`) pub/sub & live state store, BullMQ background job queue |
| **Database** | PostgreSQL 16 (`pg`), SQL migrations managed via `node-pg-migrate` |
| **Integrations** | Google OAuth 2.0, Stripe Checkout & Webhooks, Mailjet API / Nodemailer |

---

## 📁 Architecture

```text
ChessCoin/
├── docker-compose.yml           # Local PostgreSQL 16 & Redis 7 services
├── ChessCoin/                   # Application UI screenshots
├── backend/
│   ├── migrations/              # Sequential SQL migrations (001_init → 012_direct_messages)
│   └── src/
│       ├── config/              # PostgreSQL pool configuration
│       ├── controllers/         # Auth, Games, PvP, Leagues, Tournaments, Stripe, Explorer, Social
│       ├── middleware/          # JWT & Tournament Admin route guards
│       ├── migrations/          # Custom migration runner & CLI
│       ├── realtime/            # Socket.IO server, presence tracking, Redis pub/sub, tournament events
│       ├── routes/              # Versioned REST API routers (/api/auth, /api/v1/*)
│       ├── schemas/             # Zod request & socket payload schemas
│       ├── services/            # Core domain logic, Stockfish analysis, BullMQ jobs, Stripe, Mail
│       └── utils/               # Elo math, league rules, accuracy calculation, TCN/PGN helpers
└── frontend/
    ├── public/                  # Stockfish 19 WASM/JS worker assets
    └── src/
        ├── Pages/               # Player pages & /admin/* tournament console
        ├── components/          # Board, analysis, leagues, messaging, profile, sidebar, UI primitives
        ├── context/             # AuthProvider & global auth state
        ├── data/                # Bot profiles, ECO opening book, league data
        ├── hooks/               # Socket hooks, move playback, keyboard navigation, layout hooks
        ├── lib/                 # API clients, Zod form schemas, PGN/TCN utilities
        └── services/            # Client-side Stockfish worker, bot engine, sound effects
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** `v20+` and **npm**
- **Docker & Docker Compose** (recommended for PostgreSQL 16 & Redis 7), or local PostgreSQL + Redis instances

### 1. Clone the Repository

```bash
git clone https://github.com/dhruviltejani/ChessCoin.git
cd ChessCoin
```

### 2. Start PostgreSQL & Redis

```bash
docker compose up -d
```

> This starts `postgres:16-alpine` on port `5432` (`chesscoin_dev`) and `redis:7-alpine` on port `6379`.

### 3. Setup the Backend

```bash
cd backend
npm install
```

Create your `.env` file from the template:

```bash
# Linux / macOS
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Update `backend/.env` with your PostgreSQL password (`chesscoin_dev_password` if using `docker-compose.yml`), `JWT_SECRET`, and any optional integrations, then run migrations and start the dev server:

```bash
npm run migrate:up
npm run dev
```

The backend API + Socket.IO server will start on `http://localhost:5000` (health check at `GET /health`).

### 4. Setup the Frontend

Open a new terminal in the repository root:

```bash
cd frontend
npm install
```

Create `frontend/.env` from `frontend/.env.example`:

```bash
# Linux / macOS
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Start the Vite development server:

```bash
npm run dev
```

Visit **`http://localhost:5173`** in your browser.

---

## ⚙️ Environment Variables

<details>
<summary><b>Backend (<code>backend/.env</code>)</b></summary>

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `PORT` | Backend HTTP & Socket.IO port | `5000` |
| `JWT_SECRET` | Secret key for signing JWTs | *Required* |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `FRONTEND_URL` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://postgres:chesscoin_dev_password@localhost:5432/chesscoin_dev` |
| `DIRECT_DATABASE_URL` | Direct unpooled Postgres URL for migrations (e.g., Neon) | *Optional* |
| `AUTO_MIGRATE` | Auto-run migrations on startup (`false` for CI/CD) | `true` |
| `REDIS_URL` | Redis URL for multi-node WebSockets & BullMQ | `redis://localhost:6379` |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 Web Client ID | *Optional* |
| `STRIPE_SECRET_KEY` | Stripe secret key for tournament checkout & refunds | *Optional* |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`whsec_...`) | *Optional* |
| `STRIPE_CURRENCY` | Checkout currency code | `inr` |
| `MAILJET_API_KEY` / `MAILJET_API_SECRET` | Mailjet HTTPS email delivery (recommended on Render free tier) | *Optional* |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Nodemailer SMTP fallback (dev logs reset links if omitted) | *Optional* |
| `STOCKFISH_ENABLED` | Enable/disable backend post-game engine analysis | `true` |
| `STOCKFISH_FLAVOR` | Engine binary flavor (`lite-single` uses ~126 MB peak RAM) | `lite-single` |

</details>

<details>
<summary><b>Frontend (<code>frontend/.env</code>)</b></summary>

| Variable | Description | Default |
| :--- | :--- | :--- |
| `VITE_API_URL` | Backend API base URL | `http://localhost:5000` |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth 2.0 Web Client ID (must match backend) | *Optional* |

</details>

---

## 🧪 Scripts & Testing

### Backend (`cd backend`)
```bash
npm run dev            # Start API + Socket.IO server with tsx watch
npm run build          # Compile TypeScript to dist/
npm run start          # Run compiled server (--max-old-space-size=224)
npm run migrate:up     # Apply pending PostgreSQL migrations
npm run migrate:status # Inspect migration state
npm test               # Build and run unit/integration test suite (node --test)
```

### Frontend (`cd frontend`)
```bash
npm run dev            # Start Vite dev server
npm run build          # Type-check (tsc -b) and build production bundle
npm run lint           # Run ESLint across frontend sources
npm run preview        # Preview production build locally
```

---

## 📡 API Overview

| Prefix | Purpose |
| :--- | :--- |
| `GET /health` | Server & PostgreSQL connectivity health check |
| `/api/auth` | Signup, login, Google OAuth, handle/email checks, password reset |
| `/api/v1/pvp` | Ratings, matchmaking queue, open challenges, live game state |
| `/api/v1/games` | Bot/local completion, history, stats, PGN export, Stockfish analysis |
| `/api/v1/leagues` | Calibration status, tier divisions, weekly cohort standings |
| `/api/v1/tournaments` | Public tournament listing, Stripe checkout, enrollment, refund previews |
| `/api/v1/admin/tournaments` | Admin tournament CRUD & global/per-event refund rules |
| `/api/v1/explorer` | Opening explorer position stats & background indexing jobs |
| `/api/v1/players` | Public player profiles, rating trends, and game archives |
| `/api/v1/friends` | Friend directory search, requests, and responses |
| `/api/v1/messages` | Conversations list, direct chat threads, read state |
| `/api/v1/inbox` | Notifications feed and read-state management |
| `POST /api/v1/payments/stripe/webhook` | Raw-body Stripe webhook listener |
