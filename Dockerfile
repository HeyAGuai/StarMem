FROM oven/bun:1.4.4 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.4-slim
WORKDIR /app
COPY --from=build --chown=bun:bun /app /app
RUN mkdir -p /data && chown bun:bun /data
USER bun
ENV NODE_ENV=production STARMEM_DATA_DIR=/data STARMEM_SERVER_HOST=0.0.0.0 STARMEM_SERVER_PORT=37721
EXPOSE 37721
CMD ["bun", "src/cli.ts", "server"]
