# Contexte de build : poc/persistence/orm (pour partager scenario.ts)
FROM node:22-alpine
WORKDIR /orm/prisma
COPY prisma/package.json prisma/package-lock.json ./
RUN npm ci
COPY scenario.mts /orm/
COPY prisma/tsconfig.json prisma/prisma.config.ts ./
COPY prisma/prisma ./prisma
COPY prisma/src ./src
RUN npx prisma generate && npx tsc && npm prune --omit=dev
USER node
CMD ["node", "dist/prisma/src/main.js"]
