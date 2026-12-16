# Panel ve doldurma ekranını aynı kökenden sunar.
FROM node:24.23.0-bookworm-slim AS build
WORKDIR /app
COPY frontend/ ./
RUN npm ci
ARG PUBLIC_URL
ARG VITE_YEREL_DERLEME
RUN test -n "$PUBLIC_URL" && \
    printf 'VITE_API_MODE=live\nVITE_FILL_URL=%s/f\n' "$PUBLIC_URL" > apps/panel/.env.production.local && \
    printf 'VITE_API_MODE=live\nVITE_PANEL_ORIGIN=%s\n' "$PUBLIC_URL" > apps/fill/.env.production.local && \
    npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY --from=build /app/apps/panel/dist/ /usr/share/nginx/anket/panel/
COPY --from=build /app/apps/fill/dist/ /usr/share/nginx/anket/fill/
COPY docker/nginx/anket.conf.template /etc/nginx/templates/default.conf.template
ENV NGINX_ENVSUBST_FILTER=^SERVER_NAME$ SERVER_NAME=_
USER 101
HEALTHCHECK --interval=10s --timeout=4s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
