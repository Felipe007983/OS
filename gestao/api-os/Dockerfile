FROM node:20-bookworm-slim

# OpenSSL é necessário para o Prisma
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY assets ./assets
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3001

# Sincroniza o schema, roda o seed (ignorado se já houver dados) e sobe a API
CMD ["sh", "-c", "npx prisma db push --skip-generate && npx tsx prisma/seed.ts && node dist/server.js"]
