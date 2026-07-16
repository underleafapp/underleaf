FROM oven/bun:1.2 AS base
WORKDIR /app

COPY package.json bun.lock ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN bun install --frozen-lockfile

COPY packages/shared/ ./packages/shared/
COPY apps/api/ ./apps/api/

# Install TeXLive for compilation
RUN apt-get update && apt-get install -y texlive-xetex texlive-latex-extra texlive-fonts-recommended && rm -rf /var/lib/apt/lists/*

WORKDIR /app/apps/api
EXPOSE 3001

CMD ["bun", "src/index.ts"]
