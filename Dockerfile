# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:26.13.0-bookworm-slim@sha256:add5c17c14752c54d2f3d519ec46a3815684d41c33f198bcb09fb998f7dcbf68

FROM --platform=${TARGETPLATFORM} ${NODE_IMAGE} AS base
WORKDIR /app
RUN npm install --global --ignore-scripts npm@11.20.0

FROM base AS dependencies
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts && npm cache clean --force

FROM dependencies AS build
ARG NEXT_PUBLIC_API_BASE_URL=/api/v1
ARG NEXT_PUBLIC_LIVE_ROOMS=true
ARG NEXT_PUBLIC_LIVE_PREPARATION=true
ARG NEXT_PUBLIC_LIVE_ORDERS=true
ARG NEXT_PUBLIC_LIVE_SHIFTS=true
ARG NEXT_PUBLIC_LIVE_RECEIPTS=true
ARG NEXT_PUBLIC_LIVE_REFUNDS=true
ARG NEXT_PUBLIC_LIVE_RECEIPT_PRINT=browser
ARG NEXT_PUBLIC_LIVE_RECEIPT_EMAIL=true
ENV NEXT_TELEMETRY_DISABLED=1 \
  NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
  NEXT_PUBLIC_LIVE_ROOMS=${NEXT_PUBLIC_LIVE_ROOMS} \
  NEXT_PUBLIC_LIVE_PREPARATION=${NEXT_PUBLIC_LIVE_PREPARATION} \
  NEXT_PUBLIC_LIVE_ORDERS=${NEXT_PUBLIC_LIVE_ORDERS} \
  NEXT_PUBLIC_LIVE_SHIFTS=${NEXT_PUBLIC_LIVE_SHIFTS} \
  NEXT_PUBLIC_LIVE_RECEIPTS=${NEXT_PUBLIC_LIVE_RECEIPTS} \
  NEXT_PUBLIC_LIVE_REFUNDS=${NEXT_PUBLIC_LIVE_REFUNDS} \
  NEXT_PUBLIC_LIVE_RECEIPT_PRINT=${NEXT_PUBLIC_LIVE_RECEIPT_PRINT} \
  NEXT_PUBLIC_LIVE_RECEIPT_EMAIL=${NEXT_PUBLIC_LIVE_RECEIPT_EMAIL}
COPY next.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM --platform=${TARGETPLATFORM} ${NODE_IMAGE} AS runtime
ARG VCS_REF=unknown
LABEL org.opencontainers.image.source="https://github.com/Nebbilies/cafeinn-fe" \
  org.opencontainers.image.revision="${VCS_REF}"
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends dnsutils nano openssh-server \
  && rm -rf /var/lib/apt/lists/* \
  && rm -f /etc/ssh/ssh_host_*_key /etc/ssh/ssh_host_*_key.pub \
  && passwd -d root \
  && printf '%s\n' \
    'Port 22' \
    'PermitRootLogin yes' \
    'PasswordAuthentication yes' \
    'PermitEmptyPasswords yes' \
    'UsePAM no' \
    > /etc/ssh/sshd_config.d/cafeinn.conf
WORKDIR /app
COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
RUN mkdir -p /app/.next/cache && chown node:node /app/.next/cache
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod 0755 /usr/local/bin/entrypoint.sh
EXPOSE 3000 22
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then((response) => process.exit(response.status < 500 ? 0 : 1)).catch(() => process.exit(1))"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
