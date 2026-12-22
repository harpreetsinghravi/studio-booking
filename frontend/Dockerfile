# syntax=docker/dockerfile:1
# Web image: production Angular build served by unprivileged nginx, which also proxies /api to the API
# (same origin: session cookie + CSRF work without CORS).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build

# Docker's official nginx image: it tracks nginx stable releases promptly (the nginxinc "unprivileged" variants
# lagged security releases by weeks in 2026-12). Made non-root here instead: port 8080, pid in /tmp, no `user`.
FROM nginx:stable-alpine
# Upstream base images lag Alpine security fixes: apply them at build time (CI rebuilds per commit and nightly).
RUN apk upgrade --no-cache \
    && sed -i -e '/^user /d' -e 's,^pid .*,pid /tmp/nginx.pid;,' /etc/nginx/nginx.conf \
    && rm /etc/nginx/conf.d/default.conf \
    && chown -R nginx:nginx /var/cache/nginx /etc/nginx/conf.d
# templates/*.template get ${ENV} substitution at start-up (only variables that are defined; nginx's own $vars stay).
COPY nginx/templates/ /etc/nginx/templates/
COPY nginx/*.inc /etc/nginx/conf.d/
ENV API_UPSTREAM=api:8080 \
    LOGIN_RATE_LIMIT=10r/m \
    LOGIN_RATE_BURST=5 \
    APP_SEARCH_INDEXING=false
COPY --from=build /app/dist/frontend/browser/ /usr/share/nginx/html/
# nginx (uid 101) from the base image.
USER 101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
