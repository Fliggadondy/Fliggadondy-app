# ── Rudolph RoadGod — production image ────────────────────────
FROM oven/bun:1 AS base
WORKDIR /app

# Install dependencies (cached layer)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# Copy source
COPY tsconfig.json ./
COPY src ./src
COPY public ./public

# Drop privileges
RUN addgroup --system rudolph && adduser --system --ingroup rudolph rudolph \
    && chown -R rudolph:rudolph /app
USER rudolph

ENV NODE_ENV=production \
    RUDOLPH_HOST=0.0.0.0 \
    RUDOLPH_FLEET_PORT=8080 \
    RUDOLPH_P2P_PORT=8081

EXPOSE 8080 8081

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.RUDOLPH_FLEET_PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["bun", "run", "src/index.ts"]
