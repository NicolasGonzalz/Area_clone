FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /tests
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY playwright.config.js frontend.spec.js ./
ENV HOME=/tmp
CMD ["npx", "playwright", "test"]
