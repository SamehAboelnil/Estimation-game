# Multi-stage build: compile Rust server, then minimal runtime image.
FROM rust:1.82-slim AS builder

WORKDIR /app

# Install system deps for sqlx (needs OpenSSL)
RUN apt-get update && apt-get install -y pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Cache dependencies
COPY Cargo.toml Cargo.lock ./
COPY game-core/Cargo.toml game-core/
COPY server/Cargo.toml server/

# Create stub lib/main files so cargo can resolve deps
RUN mkdir -p game-core/src server/src && \
    echo "fn main() {}" > server/src/main.rs && \
    echo "pub fn _stub() {}" > game-core/src/lib.rs && \
    cargo build --release -p server && \
    rm -rf game-core/src server/src

# Copy real source
COPY game-core/src game-core/src/
COPY server/src server/src/
COPY server/migrations server/migrations/

# Build for real (only changed files recompile)
RUN touch game-core/src/lib.rs server/src/main.rs && \
    cargo build --release -p server

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y ca-certificates libssl3 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/target/release/server ./server
COPY --from=builder /app/server/migrations ./migrations

ENV PORT=8080
EXPOSE 8080

CMD ["./server"]
