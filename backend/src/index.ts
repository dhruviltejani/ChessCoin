import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./config/db.js";
import { runMigrations } from "./migrations/runner.js";
import authRoutes from "./routes/authRoutes.js";
import gameRoutes from "./routes/gameRoutes.js";
import pvpRoutes from "./routes/pvpRoutes.js";
import explorerRoutes from "./routes/explorerRoutes.js";
import playerArchiveRoutes from "./routes/playerArchiveRoutes.js";
import leagueRoutes from "./routes/leagueRoutes.js";
import leaderboardRoutes from "./routes/leaderboardRoutes.js";
import inboxRoutes from "./routes/inboxRoutes.js";
import friendsRoutes from "./routes/friendsRoutes.js";
import messagesRoutes from "./routes/messagesRoutes.js";
import {
  adminTournamentRouter,
  publicTournamentRouter,
} from "./routes/tournamentRoutes.js";
import { handleStripeWebhook } from "./controllers/stripeWebhookController.js";
import {
  initSocketServer,
  shutdownRealtimeStores,
  stopSocketServer,
} from "./realtime/socketServer.js";
import { closeJobQueue, initJobQueue } from "./services/jobQueueService.js";
import { liveStateStore } from "./services/liveStateStore.js";

dotenv.config();

const app = express();
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.FRONTEND_URL || "")
  .split(",")
  .map((url) => url.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const corsOriginValidator = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
  if (!origin) return callback(null, true);

  const normalizedOrigin = origin.replace(/\/+$/, "");

  // Allow any localhost, 127.0.0.1, or private LAN origin in non-production for multi-device testing
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(normalizedOrigin);
  const isPrivateLanOrigin =
    process.env.NODE_ENV !== "production" &&
    /^https?:\/\/(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(
      normalizedOrigin
    );
  const isConfigured = allowedOrigins.includes(normalizedOrigin);

  if (isLocalhost || isPrivateLanOrigin || isConfigured) {
    return callback(null, true);
  }
  return callback(new Error(`Origin ${origin} not allowed by CORS`));
};

// Middleware
app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
  })
);

// Stripe webhook MUST be mounted before express.json() so signature verification gets raw Buffer
app.post(
  "/api/v1/payments/stripe/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook
);

app.use(express.json({ limit: "2mb" }));

// Run database migrations on startup (set AUTO_MIGRATE=false in production when migrating via CI/CD)
const initDatabase = async () => {
  if (process.env.AUTO_MIGRATE === "false") {
    console.log("AUTO_MIGRATE=false; skipping startup migrations.");
    return;
  }
  try {
    const applied = await runMigrations();
    console.log(
      applied.length > 0
        ? `Database migrations applied: ${applied.join(", ")}`
        : "Database schema is up to date."
    );
  } catch (err) {
    console.error("Failed to run database migrations:", err);
  }
};

// Routes
app.get("/health", async (_req, res) => {
  try {
    const dbRes = await pool.query("SELECT NOW()");
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      database: "connected",
      dbTime: dbRes.rows[0].now,
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      database: "disconnected",
      error: String(err),
    });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/v1/games", gameRoutes);
app.use("/api/v1/pvp", pvpRoutes);
app.use("/api/v1/explorer", explorerRoutes);
app.use("/api/v1/players", playerArchiveRoutes);
app.use("/api/v1/leagues", leagueRoutes);
app.use("/api/v1/leaderboard", leaderboardRoutes);
app.use("/api/v1/inbox", inboxRoutes);
app.use("/api/v1/friends", friendsRoutes);
app.use("/api/v1/messages", messagesRoutes);
app.use("/api/v1/tournaments", publicTournamentRouter);
app.use("/api/v1/admin/tournaments", adminTournamentRouter);

// Start server after running migrations
const startServer = async () => {
  await initDatabase();
  await initJobQueue();
  initSocketServer(httpServer, corsOriginValidator);
  httpServer.listen(PORT, () => {
    console.log(`ChessCoin Backend + WebSocket running on http://localhost:${PORT}`);
  });
};

let shuttingDown = false;
const handleShutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] Received ${signal}, shutting down gracefully...`);
  await stopSocketServer().catch(() => undefined);
  await Promise.allSettled([
    shutdownRealtimeStores(),
    closeJobQueue(),
    liveStateStore.close(),
    pool.end(),
  ]);
  const forceExitTimer = setTimeout(() => {
    process.exit(0);
  }, 2000);
  forceExitTimer.unref();
  httpServer.close(() => {
    clearTimeout(forceExitTimer);
    process.exit(0);
  });
  httpServer.closeAllConnections?.();
};

process.on("SIGTERM", () => {
  void handleShutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void handleShutdown("SIGINT");
});

void startServer();
