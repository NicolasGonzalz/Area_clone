# Contexte de build : poc/frontend (pour partager shared/).
FROM node:22-alpine AS build
WORKDIR /app/svelte
COPY svelte/package.json svelte/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared /app/shared
COPY svelte ./
RUN npm run build

FROM nginx:1.29-alpine
COPY --from=build /app/svelte/dist /usr/share/nginx/html
