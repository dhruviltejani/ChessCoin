import dotenv from "dotenv";
import path from "path";

function parseCliArgs(argv: string[]) {
  let envFile: string | undefined;
  let dryRun = false;
  let verbose = true;
  let count: number | undefined;
  let file: string | undefined;
  let all = false;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--env" || arg === "--envPath") {
      envFile = argv[++i];
    } else if (arg.startsWith("--env=")) {
      envFile = arg.slice("--env=".length);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--quiet") {
      verbose = false;
    } else if (arg === "--all") {
      all = true;
    } else if (arg === "--file") {
      file = argv[++i];
    } else if (arg === "--count") {
      const parsed = Number.parseInt(argv[++i] || "", 10);
      if (Number.isFinite(parsed) && parsed > 0) count = parsed;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    }
  }

  const command = positional[0] || "status";
  if (count === undefined && positional[1] && /^\d+$/.test(positional[1])) {
    count = Number.parseInt(positional[1], 10);
  }

  return { command, envFile, dryRun, verbose, count, file, all };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  // Load explicit env file before importing db.ts so pool uses the target environment
  if (args.envFile) {
    dotenv.config({ path: path.resolve(process.cwd(), args.envFile), override: true });
  } else {
    dotenv.config();
  }

  const [{ pool }, { getMigrationStatus, rollbackMigrations, runMigrations }] =
    await Promise.all([import("../config/db.js"), import("./runner.js")]);

  try {
    switch (args.command) {
      case "status": {
        const report = await getMigrationStatus();
        console.log(`Target DB:      ${report.targetHost}`);
        console.log(`Migrations dir: ${report.migrationsDir}\n`);
        for (const entry of report.entries) {
          const badge = entry.status === "applied" ? "[APPLIED]" : "[PENDING]";
          const detail = entry.runOn ? ` (${entry.runOn})` : "";
          console.log(`  ${badge} ${entry.filename}${detail}`);
        }
        if (report.untrackedApplied.length > 0) {
          console.log("\nApplied in DB but missing on disk:");
          for (const extra of report.untrackedApplied) {
            console.log(`  [ORPHAN ] ${extra.name} (${extra.runOn})`);
          }
        }
        break;
      }

      case "up": {
        const applied = await runMigrations({
          dryRun: args.dryRun,
          verbose: args.verbose,
          count: args.count,
          file: args.file,
        });
        console.log(
          applied.length > 0
            ? `${args.dryRun ? "[dry-run] Would apply" : "Applied"}: ${applied.join(", ")}`
            : "Database schema is up to date."
        );
        break;
      }

      case "dry-run": {
        const preview = await runMigrations({
          dryRun: true,
          verbose: true,
          count: args.count,
          file: args.file,
        });
        console.log(
          preview.length > 0
            ? `[dry-run] Pending migrations: ${preview.join(", ")}`
            : "[dry-run] No pending migrations."
        );
        break;
      }

      case "down": {
        const count = args.all ? Number.MAX_SAFE_INTEGER : (args.count ?? 1);
        const reverted = await rollbackMigrations({
          dryRun: args.dryRun,
          verbose: args.verbose,
          count,
          file: args.file,
        });
        console.log(
          reverted.length > 0
            ? `${args.dryRun ? "[dry-run] Would revert" : "Reverted"}: ${reverted.join(", ")}`
            : "No migrations to revert."
        );
        break;
      }

      case "redo": {
        const count = args.count ?? 1;
        const reverted = await rollbackMigrations({
          dryRun: args.dryRun,
          verbose: args.verbose,
          count,
          file: args.file,
        });
        console.log(`Reverted: ${reverted.join(", ") || "none"}`);
        const reapplied = await runMigrations({
          dryRun: args.dryRun,
          verbose: args.verbose,
        });
        console.log(`Re-applied: ${reapplied.join(", ") || "none"}`);
        break;
      }

      default:
        console.error(
          "Usage: tsx src/migrations/cli.ts <status|up|down|redo|dry-run> [--env .env.neon] [--count N] [--dry-run]"
        );
        process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration command failed:", err);
  process.exit(1);
});
