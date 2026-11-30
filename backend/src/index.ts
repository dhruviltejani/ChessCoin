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
import { initSocketServer } from "./realtime/socketServer.js";
import { initJobQueue } from "./services/jobQueueService.js";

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

  // Allow any localhost or 127.0.0.1 origin (e.g., port 5173, 5174, etc.)
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin);
  const isConfigured = allowedOrigins.includes(normalizedOrigin);

  if (isLocalhost || isConfigured) {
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
app.use(express.json());

// Run database migrations on startup
const initDatabase = async () => {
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

// Start server after running migrations
const startServer = async () => {
  await initDatabase();
  initJobQueue();
  initSocketServer(httpServer, corsOriginValidator);
  httpServer.listen(PORT, () => {
    console.log(`ChessCoin Backend + WebSocket running on http://localhost:${PORT}`);
  });
};

void startServer();
