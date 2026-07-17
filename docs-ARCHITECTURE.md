# Architecture

Rudolph RoadGod is a single Bun/TypeScript process composed of independent,
gracefully-degrading modules. Any subsystem that lacks its hardware or network
dependency logs a warning and continues in a safe soft mode.

```
                       ┌──────────────────────────┐
  Cockpit UI ─HTTP────▶│  index.ts (HTTP server)  │
  Fleet API  ─HTTP────▶│  auth · CORS · rate-limit │
                       └────────────┬─────────────┘
                                    │
   ┌───────────┬───────────┬────────┼────────┬───────────┬───────────┐
   ▼           ▼           ▼        ▼        ▼           ▼           ▼
  VFS      VehicleBus  Perception  Brain  GhostGrid    Mesh        IoTBridge
 (audit)   (OBD-II)    (fatigue)  (LLM)  (scanner)  (P2P/auth)  (MQTT/HTTP/…)
   ▲                                                   ▲
   └────────── Ed25519 identity + trust anchor ────────┘  Discovery (mDNS)
```

## Trust model
`VFS` holds the node's Ed25519 identity and is the cryptographic root. `Auth`
maintains the fleet allow-list; the mesh trusts a peer only if its key is
allow-listed **and** its packet signature verifies. See `SECURITY.md`.

## Configuration
All runtime behavior is environment-driven (`src/config.ts`). See `.env.example`.

## Failure modes
- No serial port → OBD simulation mode.
- No GPIO → hardware soft mode (siren/watchdog logged, not driven).
- No fatigue model / ffmpeg → perception disabled.
- LLM offline → advisory fallbacks.
- No trusted keys + `RUDOLPH_MESH_OPEN=false` → mesh rejects unknown peers.
