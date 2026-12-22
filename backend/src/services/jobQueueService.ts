import type { Job, Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import { query } from "../config/db.js";
import {
  analyzeAndScanGame,
  indexGameIntoExplorer,
} from "./explorerService.js";
import { closeStockfishAnalyzer } from "./stockfishAnalysisService.js";

export type BackgroundJobType = "index_opening_stats" | "post_game_analysis";

interface PostGameJobPayload {
  jobType: BackgroundJobType;
  gameId: string;
}

const QUEUE_NAME = "chesscoin-post-game";

let bullQueue: Queue<PostGameJobPayload> | null = null;
let bullWorker: Worker<PostGameJobPayload> | null = null;
let bullConnection: Redis | null = null;
let initPromise: Promise<{ mode: "bullmq" | "in_process" }> | null = null;
let inProcessQueueChain: Promise<void> = Promise.resolve();
const pendingInProcessJobs = new Set<Promise<void>>();

async function executeJob(jobType: BackgroundJobType, gameId: string): Promise<void> {
  await query(
    `UPDATE background_jobs
     SET status = 'processing', attempts = attempts + 1
     WHERE job_type = $1 AND game_id = $2`,
    [jobType, gameId]
  );

  try {
    if (jobType === "index_opening_stats") {
      await indexGameIntoExplorer(gameId);
    } else if (jobType === "post_game_analysis") {
      await analyzeAndScanGame(gameId);
    }

    await query(
      `UPDATE background_jobs
       SET status = 'completed', last_error = NULL, completed_at = CURRENT_TIMESTAMP
       WHERE job_type = $1 AND game_id = $2`,
      [jobType, gameId]
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await query(
      `UPDATE background_jobs
       SET status = 'failed', last_error = $3
       WHERE job_type = $1 AND game_id = $2`,
      [jobType, gameId, msg]
    );
    throw err;
  }
}

/**
 * Initialize BullMQ queue & worker lazily when REDIS_URL is configured;
 * otherwise post-game jobs run asynchronously in-process backed by background_jobs.
 */
export async function initJobQueue(): Promise<{ mode: "bullmq" | "in_process" }> {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    console.log(
      "[jobQueue] REDIS_URL not set; using in-process async worker backed by background_jobs."
    );
    return { mode: "in_process" };
  }

  if (bullQueue && bullWorker) {
    return { mode: "bullmq" };
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const [{ Queue, Worker }, { Redis }] = await Promise.all([
      import("bullmq"),
      import("ioredis"),
    ]);

    bullConnection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });

    bullQueue = new Queue<PostGameJobPayload>(QUEUE_NAME, {
      connection: bullConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 500,
        removeOnFail: 200,
      },
    });

    const concurrency = Math.max(1, Number(process.env.JOB_QUEUE_CONCURRENCY || 1));

    bullWorker = new Worker<PostGameJobPayload>(
      QUEUE_NAME,
      async (job: Job<PostGameJobPayload>) => {
        await executeJob(job.data.jobType, job.data.gameId);
      },
      {
        connection: bullConnection,
        concurrency,
      }
    );

    bullWorker.on("failed", (job, err) => {
      console.error(`[jobQueue] BullMQ job ${job?.id} failed:`, err.message);
    });

    console.log("[jobQueue] BullMQ worker initialized on Redis.");
    return { mode: "bullmq" as const };
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

/**
 * Record and dispatch post-game jobs (Opening Explorer indexing + baseline analysis/signals).
 * Safe to invoke without awaiting on critical request/WebSocket paths.
 */
export async function enqueuePostGameJobs(
  gameId: string,
  options?: { awaitInProcess?: boolean }
): Promise<void> {
  const jobTypes: BackgroundJobType[] = ["index_opening_stats", "post_game_analysis"];

  const enqueueAndDispatch = async () => {
    for (const jobType of jobTypes) {
      await query(
        `INSERT INTO background_jobs (job_type, game_id, status, payload)
         VALUES ($1, $2, 'queued', $3::jsonb)
         ON CONFLICT (job_type, game_id) DO NOTHING`,
        [jobType, gameId, JSON.stringify({ gameId })]
      );
    }

    if (bullQueue) {
      await Promise.all(
        jobTypes.map((jobType) =>
          bullQueue!.add(
            jobType,
            { jobType, gameId },
            { jobId: `${jobType}_${gameId}` }
          )
        )
      );
      return;
    }

    const runAll = async () => {
      for (const jobType of jobTypes) {
        try {
          await executeJob(jobType, gameId);
        } catch (err) {
          console.error(`[jobQueue] In-process job ${jobType} failed for ${gameId}:`, err);
        }
      }
    };

    const runSerialized = () => {
      const next = inProcessQueueChain.then(runAll, runAll);
      inProcessQueueChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    };

    if (options?.awaitInProcess) {
      await runSerialized();
    } else {
      await new Promise<void>((resolve) => {
        setImmediate(() => {
          void runSerialized().finally(resolve);
        });
      });
    }
  };

  // Register promise synchronously so flushInProcessJobs() waits for both enqueue & execution
  const tracked = enqueueAndDispatch().catch((err) => {
    console.error(`[jobQueue] Failed to enqueue post-game jobs for ${gameId}:`, err);
  });
  pendingInProcessJobs.add(tracked);
  void tracked.finally(() => {
    pendingInProcessJobs.delete(tracked);
  });

  if (options?.awaitInProcess) {
    await tracked;
  }
}

export async function flushInProcessJobs(): Promise<void> {
  while (pendingInProcessJobs.size > 0) {
    await Promise.all([...pendingInProcessJobs]);
  }
}

/**
 * Find any unindexed completed games and process them through the explorer/analysis pipeline.
 */
export async function backfillUnindexedGames(limit = 200): Promise<{ enqueued: number }> {
  const res = await query(
    `SELECT id FROM games
     WHERE status = 'completed' AND indexed_for_explorer = false
     ORDER BY ended_at DESC NULLS LAST
     LIMIT $1`,
    [limit]
  );

  for (const row of res.rows) {
    await enqueuePostGameJobs(row.id as string, { awaitInProcess: true });
  }

  return { enqueued: res.rows.length };
}

export async function listRecentBackgroundJobs(limit = 30) {
  const res = await query(
    `SELECT id, job_type, game_id, status, attempts, last_error, created_at, completed_at
     FROM background_jobs
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit]
  );

  return res.rows.map((r) => ({
    id: r.id as string,
    jobType: r.job_type as string,
    gameId: r.game_id as string,
    status: r.status as string,
    attempts: Number(r.attempts),
    lastError: (r.last_error as string | null) ?? null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    completedAt: r.completed_at
      ? r.completed_at instanceof Date
        ? r.completed_at.toISOString()
        : String(r.completed_at)
      : null,
  }));
}

export async function closeJobQueue(): Promise<void> {
  if (bullWorker) {
    await bullWorker.close();
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
  if (bullConnection) {
    await bullConnection.quit();
    bullConnection = null;
  }
  await closeStockfishAnalyzer();
}
