# Game server image. Build in CI (or on the host), not on a dev PC: the release build is large.
# Only the server is served here; the web page is static hosting (docs/hosting.md).
FROM rust:slim-bookworm AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Cargo must load the whole workspace, so every member is copied; tauri-app gets a stub (never built).
COPY Cargo.toml Cargo.lock ./
COPY game-core game-core
COPY game-wasm game-wasm
COPY soak soak
COPY server server
COPY tauri-app/src-tauri/Cargo.toml tauri-app/src-tauri/Cargo.toml
RUN mkdir -p tauri-app/src-tauri/src && echo "pub fn run() {}" > tauri-app/src-tauri/src/lib.rs
COPY .sqlx .sqlx

ENV SQLX_OFFLINE=true
RUN cargo build --release -p server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/server ./server
COPY --from=builder /app/server/migrations ./migrations
# One public port only. The staff/admin listener (STAFF_PORT) is never set or exposed here.
ENV PORT=8080
EXPOSE 8080
CMD ["./server"]
