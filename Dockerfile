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
# Cài dependency production rồi GỠ toàn bộ công cụ build khỏi image chạy: npm/npx/corepack/yarn chỉ cần
# lúc build, còn runtime chỉ chạy `node dist/server.js`. Image `node` đóng gói sẵn bản npm kèm các thư viện
# riêng (tar, brace-expansion, cross-spawn…) — Trivy báo 31 lỗ hổng HIGH/CRITICAL ở đó dù code app không
# dùng chúng; gỡ đi vừa hết cảnh báo vừa giảm bề mặt tấn công. Migration chạy bằng
# `node node_modules/typeorm/cli.js` (xem docker-compose.prod.yml), không cần npm.
RUN npm ci --omit=dev \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5000
# /health/ready: DB + Redis + RabbitMQ đều sẵn sàng (503 khi đang shutdown).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/health/ready >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# Heap < memory limit của container (xem docker-compose.prod.yml).
CMD ["node", "--max-old-space-size=384", "dist/server.js"]
