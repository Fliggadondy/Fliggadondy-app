/**
 * Minimal structured logger with levels and JSON output.
 * Replaces ad-hoc console.log calls so logs are machine-parseable in
 * production (Loki/CloudWatch/Datadog) while staying dependency-free.
 *
 * Level is controlled by RUDOLPH_LOG_LEVEL (debug|info|warn|error).
 * Format is controlled by RUDOLPH_LOG_FORMAT (json|pretty).
 */
type Level = "debug" | "info" | "warn" | "error";

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const activeLevel: Level =
  (process.env.RUDOLPH_LOG_LEVEL as Level) in LEVELS
    ? (process.env.RUDOLPH_LOG_LEVEL as Level)
    : "info";

const format = process.env.RUDOLPH_LOG_FORMAT === "pretty" ? "pretty" : "json";

function emit(level: Level, module: string, msg: string, meta?: unknown) {
  if (LEVELS[level] < LEVELS[activeLevel]) return;
  const ts = new Date().toISOString();
  if (format === "pretty") {
    const line = `${ts} ${level.toUpperCase().padEnd(5)} [${module}] ${msg}`;
    const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
    meta !== undefined ? sink(line, meta) : sink(line);
    return;
  }
  const record: Record<string, unknown> = { ts, level, module, msg };
  if (meta !== undefined) {
    record.meta = meta instanceof Error ? { message: meta.message, stack: meta.stack } : meta;
  }
  const sink = level === "error" ? console.error : console.log;
  sink(JSON.stringify(record));
}

export const log = {
  debug: (module: string, msg: string, meta?: unknown) => emit("debug", module, msg, meta),
  info: (module: string, msg: string, meta?: unknown) => emit("info", module, msg, meta),
  warn: (module: string, msg: string, meta?: unknown) => emit("warn", module, msg, meta),
  error: (module: string, msg: string, meta?: unknown) => emit("error", module, msg, meta),
};
