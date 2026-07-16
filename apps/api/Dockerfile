FROM oven/bun:1.2 AS base
WORKDIR /app

COPY package.json bun.lock ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN bun install --frozen-lockfile

COPY packages/shared/ ./packages/shared/
COPY apps/api/ ./apps/api/

# Install Typst for compilation
RUN apt-get update && apt-get install -y curl && \
  curl -fsSL https://github.com/typst/typst/releases/latest/download/typst-x86_64-unknown-linux-musl.txz -o /tmp/typst.txz && \
  tar -xJf /tmp/typst.txz -C /tmp/ && \
  mv /tmp/typst-x86_64-unknown-linux-musl/typst /usr/local/bin/typst && \
  rm -rf /tmp/typst.txz /tmp/typst-x86_64-unknown-linux-musl /var/lib/apt/lists/*

WORKDIR /app/apps/api
EXPOSE 3001

CMD ["bun", "src/index.ts"]
