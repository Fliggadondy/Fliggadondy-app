# 🦌 Rudolph RoadGod

**Sovereign fleet-management monolith** for long-haul trucks: cryptographically
signed audit logs, driver-fatigue detection, OBD-II telemetry, an authenticated
peer-to-peer fleet mesh, and a universal IoT bridge — all in a single Bun
process that degrades gracefully when hardware or network is absent.

> Status: **v2.0.0 — production-hardened.** See [`CHANGELOG.md`](./CHANGELOG.md)
> for the security and correctness fixes in this release.

---

## Quick start

```bash
bun install
cp .env.example .env          # then set RUDOLPH_API_TOKEN (openssl rand -hex 32)
bun run start                 # cockpit at http://localhost:8080
```

Runs with **no hardware**: missing serial/GPIO/camera/LLM each fall back to a
safe soft mode automatically.

### Scripts
| Command | Purpose |
| --- | --- |
| `bun run start` | Start the server + all subsystems |
| `bun run dev` | Watch mode |
| `bun test` | Run the test suite |
| `bun run typecheck` | Strict type-check |
| `bun run build` | Bundle to `./dist` |
| `bun run demo` | Hardware-free interactive demo |

### Docker
```bash
docker build -t rudolph-roadgod .
docker run -p 8080:8080 -p 8081:8081 --env-file .env rudolph-roadgod
```

---

## Architecture

Twelve independent modules coordinated by `src/index.ts`. See
[`docs-ARCHITECTURE.md`](./docs-ARCHITECTURE.md) for the full diagram.

| Module | File | Role |
| --- | --- | --- |
| VFS | `src/modules/VFS.ts` | Ed25519-signed, append-only audit log (SQLite, WAL). `integrityCheck()` verifies the whole chain. |
| Auth | `src/modules/Auth.ts` | API bearer-token gate + fleet trusted-key allow-list. |
| HardwareGovernor | `src/modules/HardwareGovernor.ts` | GPIO siren / watchdog / IR strobe with soft-mode fallback. |
| VehicleBus | `src/modules/VehicleBus.ts` | OBD-II serial reader (validated frames) + simulation. |
| Perception | `src/modules/Perception.ts` | ffmpeg + TensorFlow.js fatigue detection. |
| Brain | `src/modules/Brain.ts` | Timeout-bounded Ollama LLM advisory. |
| GhostGrid | `src/modules/GhostGrid.ts` | Optional proxied reachability scanner (real HTTP signals). |
| Mesh | `src/modules/Mesh.ts` | Authenticated P2P WebSocket fabric (signed, replay-protected). |
| Discovery | `src/modules/Discovery.ts` | mDNS/Bonjour node discovery. |
| IoTBridge | `src/modules/IoTBridge.ts` | MQTT / HTTP / WS / Serial / TCP / CoAP adapters. |
| RudolphChat | `src/modules/RudolphChat.ts` | Architecture-aware co-pilot (audited, gated actions). |
| Logger / Netguard | `src/modules/` | Structured JSON logging; SSRF guard. |

---

## HTTP API

Read-only endpoints are public; **mutating endpoints require**
`Authorization: Bearer $RUDOLPH_API_TOKEN`.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | – | Readiness / liveness probe |
| GET | `/api/telemetry` | – | Live vehicle + fleet state |
| GET | `/api/logs?limit=` | – | Recent audit records |
| GET | `/api/iot/devices` | – | Registered IoT devices |
| GET | `/api/mesh/status` | – | Peer count |
| GET | `/api/chat/history` | – | Chat transcript |
| POST | `/api/chat` | ✅ | Talk to Rudolph |
| POST | `/api/alert` | ✅ | Trigger siren |
| POST | `/api/iot/add` · `/api/iot/send` | ✅ | Manage IoT devices |
| POST | `/api/mesh/broadcast` | ✅ | Broadcast to fleet |

CORS is denied by default (allow-list via `RUDOLPH_CORS_ORIGINS`); all traffic
is per-IP rate-limited and body-size capped.

---

## Security

See [`SECURITY.md`](./SECURITY.md). Highlights: signed audit chain, fleet
trust anchor, bearer-auth on mutations, SSRF protection, and AI actions
disabled by default. Report vulnerabilities privately via GitHub Security
Advisories.

## Configuration

Every runtime value is environment-driven — see [`.env.example`](./.env.example).

## License

AGPL-3.0-or-later. See [`LICENSE`](./LICENSE).
