# syntax=docker/dockerfile:1.7

# The browser app as a container, for the local stack and for hosts that are not Azure Static Web Apps.
# Two stages: build the static files, then serve them with unprivileged nginx. The API address is not
# baked in: set API_BASE_URL when the container starts (see docker/40-write-config.sh).

ARG NODE_IMAGE=node:22-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.27-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build

FROM ${NGINX_IMAGE} AS runtime
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-write-config.sh /docker-entrypoint.d/40-write-config.sh
COPY --from=build /src/dist /usr/share/nginx/html

# The start-up script runs as the unprivileged user and writes the one file that depends on the
# environment, so that file (and only that one) is made writable for it. The base image's alpine packages
# are upgraded too, so security fixes released after the base image was built are in the image we ship.
USER root
RUN apk upgrade --no-cache \
    && chmod +x /docker-entrypoint.d/40-write-config.sh \
    && : > /usr/share/nginx/html/config.json \
    && chown 101:101 /usr/share/nginx/html/config.json

LABEL org.opencontainers.image.title="cv-foundry-web"
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=4s --start-period=5s --retries=5 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
USER 101
