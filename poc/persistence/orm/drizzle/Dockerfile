# Contexte de build : poc/persistence/orm (pour partager scenario.ts)
FROM node:22-alpine
WORKDIR /orm/drizzle
COPY drizzle/package.json drizzle/package-lock.json ./
RUN npm ci
COPY scenario.mts /orm/
COPY drizzle/tsconfig.json ./
COPY drizzle/src ./src
RUN npx tsc && npm prune --omit=dev
USER node
CMD ["node", "dist/drizzle/src/main.js"]
