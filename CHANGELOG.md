# Changelog

All notable changes to this project are documented here.
This project adheres to [Semantic Versioning](https://semver.org/).

## [2.0.0] — Production hardening

### Fixed (critical)
- **Audit log cryptography.** The Ed25519 identity was being signed with the
  streaming `createSign("SHA256")` / `createVerify` API, which throws for
  Ed25519. Sealing the audit log and verifying mesh packets was non-functional.
  Reimplemented with the one-shot `crypto.sign(null, …)` / `crypto.verify` API.
- **Mesh trust anchor.** Packets were verified against the public key carried
  inside the packet itself, so any self-signed packet passed. Peers must now be
  in an explicit trusted-keys allow-list, with nonce replay protection and
  timestamp bounds.

### Added
- Bearer-token authentication on all mutating API endpoints (constant-time).
- CORS allow-list, per-IP rate limiting, and request body-size limits.
- `/health` readiness endpoint and Docker `HEALTHCHECK`.
- SSRF protection (`Netguard`) for chat fetch/scan and IoT HTTP adapters.
- Structured JSON logging (`Logger`) replacing ad-hoc `console.*`.
- Test suite (`bun test`): VFS crypto/integrity, Netguard, Auth, OBD parsing.
- CI (type-check, tests, build) and CodeQL scanning workflows.
- Production `Dockerfile` (non-root, healthcheck) and `.dockerignore`.
- `SECURITY.md`, expanded `.env.example`, `.editorconfig`, Prettier config.

### Changed
- Fatigue threshold corrected to fire on **high** fatigue probability
  (default 0.85) and made configurable.
- OBD-II parsing validates frames to prevent `NaN` telemetry.
- LLM calls are timeout-bounded and degrade gracefully.
- GhostGrid detection now uses real HTTP signals instead of randomness and is
  a no-op without a configured proxy list.
- Chat system prompt no longer instructs the model to "never refuse"; it is
  safety-first and may decline unsafe requests.
- Node fingerprint derived from a SHA-256 of the public key instead of brittle
  string offsets.
- Removed unused `canvas` / `ethers` dependencies; added the missing
  `@serialport/parser-readline` dependency.
