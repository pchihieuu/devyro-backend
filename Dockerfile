FROM node:22-alpine AS development

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN npm install

COPY entrypoint.sh .
RUN chmod +x entrypoint.sh

EXPOSE 5000

ENTRYPOINT ["./entrypoint.sh"]


# ───────────────────────── Production ─────────────────────────
# docker build --target production -t devyro-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS production
ENV NODE_ENV=production \
    TZ=UTC
WORKDIR /app
# tini: PID 1 đúng nghĩa — chuyển SIGTERM cho Node (graceful shutdown) và gom zombie.
RUN apk add --no-cache tini
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5000
# /health/ready: DB + Redis + RabbitMQ đều sẵn sàng (503 khi đang shutdown).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/health/ready >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# Heap < memory limit của container (xem docker-compose.prod.yml).
CMD ["node", "--max-old-space-size=384", "dist/server.js"]
