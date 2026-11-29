FROM oven/bun:1-alpine

RUN apk add --no-cache git ripgrep

WORKDIR /app
COPY package.json bunfig.toml ./
COPY dist/mcp-server.mjs ./dist/mcp-server.mjs

ENV NODE_ENV=production
ENV BATCH_FAST_AUTO_UPDATE=0

USER bun

# --no-env-file and the image's own empty bunfig.toml: Bun would otherwise read .env and
# bunfig.toml from the working directory, which is the mounted workspace.
# Without its JIT compiler Bun holds about a third of the memory at the peak (docs/BENCHMARK.md)
ENV BUN_JSC_useJIT=false
ENTRYPOINT ["bun", "--no-env-file", "--config=/app/bunfig.toml", "/app/dist/mcp-server.mjs"]
