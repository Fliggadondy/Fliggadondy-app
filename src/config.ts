/**
 * Central configuration. All secrets and environment-specific values come
 * from environment variables; the defaults here are safe for local/dev only.
 * Never commit real contract addresses, tokens, or proxies to this file.
 */
function num(env: string | undefined, fallback: number): number {
  const n = Number(env);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function bool(env: string | undefined, fallback = false): boolean {
  if (env === undefined) return fallback;
  return env === "1" || env.toLowerCase() === "true";
}

export const CONFIG = {
  // -- Identity & storage --
  IDENTITY_PATH: process.env.RUDOLPH_IDENTITY_PATH || "./rudolph.identity",
  TRUSTED_KEYS_PATH: process.env.RUDOLPH_TRUSTED_KEYS || "./rudolph.trusted",
  VFS_PATH: process.env.RUDOLPH_VFS_PATH || "./vfs",

  // -- Hardware --
  VEHICLE_PORT: process.env.RUDOLPH_VEHICLE_PORT || "/dev/ttyUSB0",
  DRIVER_CAMERA: process.env.RUDOLPH_CAMERA || "/dev/video0",
  MODEL_PATH: process.env.RUDOLPH_MODEL_PATH || "./models/fatigue/model.json",
  GPIO_SIREN: num(process.env.RUDOLPH_GPIO_SIREN, 17),
  GPIO_WATCHDOG: num(process.env.RUDOLPH_GPIO_WATCHDOG, 18),
  GPIO_IR_STROBE: num(process.env.RUDOLPH_GPIO_IR_STROBE, 23),

  // -- Blockchain --
  CHAIN_RPC: process.env.RUDOLPH_RPC || "http://localhost:8545",
  TCOIN_CONTRACT: process.env.RUDOLPH_TCOIN || "",
  DISPATCH_CONTRACT: process.env.RUDOLPH_DISPATCH || "",

  // -- Networking --
  FLEET_PORT: num(process.env.RUDOLPH_FLEET_PORT, 8080),
  P2P_PORT: num(process.env.RUDOLPH_P2P_PORT, 8081),
  HOST: process.env.RUDOLPH_HOST || "0.0.0.0",

  // -- Perception --
  // Fatigue score in [0,1]; fire when the model's fatigue probability
  // EXCEEDS this threshold. 0.85 = high-confidence fatigue.
  CRITICAL_FATIGUE_THRESHOLD: (() => {
    const t = Number(process.env.RUDOLPH_FATIGUE_THRESHOLD);
    return Number.isFinite(t) && t > 0 && t < 1 ? t : 0.85;
  })(),
  SENSOR_TIMEOUT_MS: num(process.env.RUDOLPH_SENSOR_TIMEOUT_MS, 10000),

  // -- GhostGrid --
  PROXY_LIST: (process.env.RUDOLPH_PROXIES || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean),

  // -- AI / LLM --
  OLLAMA_API: process.env.RUDOLPH_OLLAMA || "http://127.0.0.1:11434/api/generate",
  OLLAMA_MODEL: process.env.RUDOLPH_MODEL || "qwen2.5:3b",
  LLM_TIMEOUT_MS: num(process.env.RUDOLPH_LLM_TIMEOUT_MS, 15000),

  // -- IoT Bridge --
  MQTT_BROKER: process.env.RUDOLPH_MQTT || "mqtt://localhost:1883",
  IOT_HTTP_TIMEOUT: num(process.env.RUDOLPH_IOT_HTTP_TIMEOUT, 5000),

  // -- Security --
  API_TOKEN: process.env.RUDOLPH_API_TOKEN || "",
  // When true and no trusted-keys file exists, the mesh accepts any peer
  // (dev only). Defaults to false: fail closed.
  MESH_OPEN: bool(process.env.RUDOLPH_MESH_OPEN, false),
  // Comma-separated CORS allow-list. Empty = same-origin only.
  CORS_ORIGINS: (process.env.RUDOLPH_CORS_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  RATE_LIMIT_WINDOW_MS: num(process.env.RUDOLPH_RATE_WINDOW_MS, 60000),
  RATE_LIMIT_MAX: num(process.env.RUDOLPH_RATE_MAX, 120),
  MAX_BODY_BYTES: num(process.env.RUDOLPH_MAX_BODY_BYTES, 65536),
  // Block SSRF to private/loopback ranges from chat FETCH/SCAN unless opted in.
  ALLOW_PRIVATE_FETCH: bool(process.env.RUDOLPH_ALLOW_PRIVATE_FETCH, false),
  // Master switch: allow the LLM chat layer to execute side-effecting commands.
  ENABLE_CHAT_COMMANDS: bool(process.env.RUDOLPH_ENABLE_CHAT_COMMANDS, false),
} as const;

export type Config = typeof CONFIG;
