import { serve } from "bun";
import { existsSync } from "fs";
import { CONFIG } from "./config";
import { log } from "./modules/Logger";
import { Auth } from "./modules/Auth";
import { RUDOLPH_VFS } from "./modules/VFS";
import { HardwareGovernor } from "./modules/HardwareGovernor";
import { VehicleBus } from "./modules/VehicleBus";
import { Perception } from "./modules/Perception";
import { Brain } from "./modules/Brain";
import { GhostGrid } from "./modules/GhostGrid";
import { RudolphMesh } from "./modules/Mesh";
import { Discovery } from "./modules/Discovery";
import { IoTBridge } from "./modules/IoTBridge";
import { RudolphChat } from "./modules/RudolphChat";

// --
// RUDOLPH ROADGOD -- Sovereign Fleet Monolith (entry point)
// --

const auth = new Auth();
const vfs = new RUDOLPH_VFS();
auth.trustSelf(vfs.publicKey); // trust our own key for local mesh loopback
const hw = new HardwareGovernor();
const bus = new VehicleBus();
const per = new Perception(hw);
const br = new Brain();
const grid = new GhostGrid();
const mesh = new RudolphMesh(vfs, auth);
const discovery = new Discovery(mesh);
const iot = new IoTBridge(vfs);
const rudolph = new RudolphChat({ vfs, bus, grid, mesh, iot, hw, perception: per });

// -- Lightweight in-memory rate limiter (per client IP) --
const buckets = new Map<string, { count: number; reset: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const b = buckets.get(ip);
  if (!b || now > b.reset) {
    buckets.set(ip, { count: 1, reset: now + CONFIG.RATE_LIMIT_WINDOW_MS });
    return false;
  }
  b.count++;
  return b.count > CONFIG.RATE_LIMIT_MAX;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (CONFIG.CORS_ORIGINS.length && origin && CONFIG.CORS_ORIGINS.includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Vary"] = "Origin";
    h["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  }
  return h;
}

function json(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) });
}

async function readJson(req: Request): Promise<any> {
  const len = Number(req.headers.get("content-length") || "0");
  if (len > CONFIG.MAX_BODY_BYTES) throw new Error("payload too large");
  const text = await req.text();
  if (text.length > CONFIG.MAX_BODY_BYTES) throw new Error("payload too large");
  return text ? JSON.parse(text) : {};
}

async function boot() {
  log.info("boot", "RUDOLPH ROADGOD booting...");

  await bus.connect();
  await per.init();

  per.start((score) => {
    hw.alert();
    vfs.seal("ALARM", { score });
    mesh.broadcast("DRIVER_FATIGUE", { score, speed: bus.state.speed });
  });

  grid.onThreatDetected((threat) => mesh.broadcast("INFRA_HAZARD", threat));

  await discovery.start(vfs.fingerprint());

  const heartbeat = setInterval(async () => {
    if (per.available && Date.now() - per.lastPulse > CONFIG.SENSOR_TIMEOUT_MS) {
      hw.kill();
      log.error("watchdog", "SENSOR TIMEOUT - killing outputs");
      vfs.seal("CRITICAL", { reason: "SENSOR_TIMEOUT" });
    }
    const adv = await br.ask(bus.state, grid.threats);
    log.info("rudolph", adv);
  }, 5000);
  heartbeat.unref?.();

  const server = serve({
    port: CONFIG.FLEET_PORT,
    hostname: CONFIG.HOST,
    async fetch(req) {
      const url = new URL(req.url);
      const origin = req.headers.get("origin");
      const ip =
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        server.requestIP(req)?.address ||
        "unknown";

      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }

      // -- Public: health & readiness --
      if (url.pathname === "/health" || url.pathname === "/healthz") {
        return json(
          {
            status: "ok",
            uptime: process.uptime(),
            vehicleConnected: bus.state.connected,
            hardware: hw.available,
            perception: per.available,
            peers: mesh.getPeerCount(),
          },
          200,
          origin
        );
      }

      if (rateLimited(ip)) return json({ error: "rate limit exceeded" }, 429, origin);

      // -- Cockpit HTML (public read-only) --
      if (url.pathname === "/" || url.pathname === "/cockpit") {
        const htmlPath = "./public/cockpit.html";
        if (existsSync(htmlPath)) {
          return new Response(Bun.file(htmlPath), { headers: { "Content-Type": "text/html" } });
        }
        return new Response("Cockpit not found", { status: 404 });
      }

      // -- Public read-only telemetry --
      if (url.pathname === "/api/telemetry") {
        return json(
          {
            vehicle: bus.state,
            threats: grid.getRecent(10),
            meshPeers: mesh.getPeerCount(),
            iotDevices: iot.listDevices(),
            hwAvailable: hw.available,
            perceptionAvailable: per.available,
            nodeFingerprint: vfs.fingerprint(),
          },
          200,
          origin
        );
      }

      if (url.pathname === "/api/logs") {
        const limit = parseInt(url.searchParams.get("limit") || "50", 10);
        return json(vfs.queryLogs(limit), 200, origin);
      }

      if (url.pathname === "/api/iot/devices") {
        return json(iot.listDevices(), 200, origin);
      }

      if (url.pathname === "/api/mesh/status") {
        return json({ peers: mesh.getPeerCount() }, 200, origin);
      }

      if (url.pathname === "/api/chat/history") {
        return json(rudolph.getHistory(), 200, origin);
      }

      // -- Mutating endpoints require bearer auth --
      const isMutation = req.method === "POST";
      if (isMutation && !auth.checkBearer(req.headers.get("authorization"))) {
        return json({ error: "unauthorized" }, 401, origin);
      }

      try {
        if (url.pathname === "/api/chat" && req.method === "POST") {
          const body = await readJson(req);
          if (typeof body.message !== "string") return json({ error: "message required" }, 400, origin);
          const response = await rudolph.chat(body.message);
          return json({ response, timestamp: Date.now() }, 200, origin);
        }

        if (url.pathname === "/api/iot/add" && req.method === "POST") {
          const body = await readJson(req);
          if (!body?.id || !body?.protocol || !body?.address) {
            return json({ error: "id, protocol, address required" }, 400, origin);
          }
          const ok = await iot.addDevice(body);
          return json({ success: ok }, ok ? 200 : 400, origin);
        }

        if (url.pathname === "/api/iot/send" && req.method === "POST") {
          const { deviceId, payload } = await readJson(req);
          if (!deviceId) return json({ error: "deviceId required" }, 400, origin);
          const ok = await iot.send(deviceId, payload);
          return json({ success: ok }, ok ? 200 : 400, origin);
        }

        if (url.pathname === "/api/mesh/broadcast" && req.method === "POST") {
          const { type, metadata } = await readJson(req);
          if (typeof type !== "string") return json({ error: "type required" }, 400, origin);
          mesh.broadcast(type, metadata ?? {});
          return json({ success: true }, 200, origin);
        }

        if (url.pathname === "/api/alert" && req.method === "POST") {
          hw.alert();
          vfs.seal("MANUAL_ALERT", { source: "api", ip });
          return json({ triggered: true }, 200, origin);
        }
      } catch (e: any) {
        return json({ error: e?.message || "bad request" }, 400, origin);
      }

      return json({ error: "not found" }, 404, origin);
    },
  });

  vfs.seal("BOOT", {
    modules: ["VFS", "HW", "BUS", "PERCEPTION", "BRAIN", "GHOSTGRID", "MESH", "DISCOVERY", "IOT", "RUDOLPH_CHAT"],
  });

  log.info("boot", `RUDOLPH online`, {
    fleetPort: CONFIG.FLEET_PORT,
    p2pPort: CONFIG.P2P_PORT,
    cockpit: `http://localhost:${CONFIG.FLEET_PORT}`,
    authEnabled: Boolean(CONFIG.API_TOKEN),
  });

  // -- Graceful shutdown --
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info("shutdown", `Received ${signal}, shutting down...`);
    clearInterval(heartbeat);
    try { server.stop(); } catch {}
    hw.kill();
    per.stop();
    bus.disconnect();
    mesh.shutdown();
    discovery.stop();
    iot.shutdown();
    vfs.seal("SHUTDOWN", { reason: signal });
    vfs.close();
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("uncaughtException", (err) => {
    log.error("fatal", "uncaught exception", err);
  });
  process.on("unhandledRejection", (reason) => {
    log.error("fatal", "unhandled rejection", reason);
  });
}

boot().catch((e) => {
  log.error("boot", "FATAL BOOT FAILURE", e);
  process.exit(1);
});
