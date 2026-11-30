# Contexte de build : poc/frontend (pour partager shared/).
FROM node:22-alpine AS build
WORKDIR /app/vue
COPY vue/package.json vue/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared /app/shared
COPY vue ./
RUN npm run build

FROM nginx:1.29-alpine
COPY --from=build /app/vue/dist /usr/share/nginx/html
