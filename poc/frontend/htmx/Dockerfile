# Contexte de build : poc/frontend (pour partager shared/).
# Pas de build : le serveur rend le HTML à chaque requête.
FROM node:22-alpine
WORKDIR /app/htmx
COPY htmx/package.json htmx/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY shared /app/shared
COPY htmx ./
ENV PORT=80
CMD ["node", "src/server.js"]
