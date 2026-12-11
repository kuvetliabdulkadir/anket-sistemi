# API'yi derler ve yalnız çalışma zamanı bağımlılıklarını taşır.
FROM node:24.23.0-bookworm-slim AS build
WORKDIR /app
COPY backend-nest/package*.json ./
RUN npm ci
COPY backend-nest/ ./
RUN npm run build

FROM node:24.23.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY backend-nest/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/db/sql ./src/db/sql
# Hazır şablon ve soru bankası (seed-content.js --file icerik/hazir-icerik.json)
COPY backend-nest/icerik ./icerik
COPY --chmod=755 docker/entrypoint-api.sh ./
COPY docker/db-grants.mjs docker/db-grants.sql ./
RUN sed -i 's/\r$//' entrypoint-api.sh
USER node
HEALTHCHECK --interval=10s --timeout=4s --start-period=2m CMD node -e "fetch('http://127.0.0.1:3000/api/branding').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/entrypoint-api.sh"]
