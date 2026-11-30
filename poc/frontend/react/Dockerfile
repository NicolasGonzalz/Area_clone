# Contexte de build : poc/frontend (pour partager shared/).
FROM node:22-alpine AS build
WORKDIR /app/react
COPY react/package.json react/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared /app/shared
COPY react ./
RUN npm run build

FROM nginx:1.29-alpine
COPY --from=build /app/react/dist /usr/share/nginx/html
