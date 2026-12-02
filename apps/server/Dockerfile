# Une seule image pour les trois processus : api, worker et migrations.
# La commande lancée est choisie par docker compose (voir compose.yaml à la racine).

# --- Étape 1 : compilation TypeScript -> JavaScript ---
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# --- Étape 2 : image finale, sans les outils de dev ---
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY openapi.yaml ./
USER node
CMD ["node", "dist/api/main.js"]