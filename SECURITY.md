# Security Policy

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories
("Report a vulnerability" on the Security tab) or by email to the maintainer.
Do **not** open public issues for undisclosed vulnerabilities.

We aim to acknowledge reports within 72 hours.

## Security Model

Rudolph RoadGod controls physical vehicle hardware and a fleet mesh, so it is
built to fail **closed**:

| Surface | Control |
| --- | --- |
| Mutating HTTP API (`/api/chat`, `/api/alert`, `/api/iot/*`, `/api/mesh/broadcast`) | Requires `Authorization: Bearer <RUDOLPH_API_TOKEN>`, constant-time compared. With no token set, these endpoints reject all requests. |
| CORS | Denied by default; only origins in `RUDOLPH_CORS_ORIGINS` are allowed. |
| Rate limiting | Per-IP token bucket (`RUDOLPH_RATE_MAX` / window). |
| Request bodies | Capped at `RUDOLPH_MAX_BODY_BYTES` (default 64 KiB) and JSON-validated. |
| Audit log | Ed25519-signed with the one-shot EdDSA API; `integrityCheck()` verifies the whole chain. |
| Fleet mesh | Peers must be in the trusted-keys allow-list; packets are signature-verified, nonce-replay-protected, and time-bounded. |
| AI command execution | Disabled unless `RUDOLPH_ENABLE_CHAT_COMMANDS=true`; even then only an allow-list of audited actions runs. |
| SSRF | Chat `FETCH`/`SCAN` and IoT HTTP adapters block loopback/private ranges unless `RUDOLPH_ALLOW_PRIVATE_FETCH=true`. |

## Secrets

Never commit `.env`, `*.identity`, or `rudolph.trusted`. The node private key
is written with `0600` permissions. Rotate `RUDOLPH_API_TOKEN` on any suspected
exposure.
