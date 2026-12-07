import "reflect-metadata";
import express, { Express } from "express";
import cors from "cors";
import morgan from "morgan";
import { logger, morganStream } from "./utils/logger";
import { requestId } from "./middlewares/requestId.middleware";
import { requestContext } from "./observability/request-context";
import { apiLimiter } from "./middlewares/rateLimiter.middleware";
import { apiRouters } from "./routes";
import docsRoutes, { warnOpenApiProblems } from "./routes/docs.route";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware";
import { API_PREFIX, ROUTES } from "./constants/routes";
import helmet from "helmet";
import { config } from "./config/env.config";
import cookieParser from "cookie-parser";
import {
  recordMountBase,
  setupMetrics,
} from "./middlewares/metrics.middleware";
import { AppDataSource } from "./config/database.config";
import { redisClient } from "./config/redis.config";
import { mqService } from "./services/message-queue.service";
import { lifecycle } from "./lifecycle";
import { getAllowedOrigins } from "./utils/origins.util";

const app: Express = express();

// Must run before everything else — every log line and error response
// downstream (including inside setupMetrics/helmet) can reference req.id.
app.use(requestId);

// Mở AsyncLocalStorage cho từng request (requestId + đếm SQL) — dùng để gắn
// requestId vào log slow-query và phát hiện N+1. Phải nằm ngay sau requestId.
app.use(requestContext);

setupMetrics(app);

// OBSERVABILITY GAP: morgan was a declared dependency with a ready-made
// morganStream (utils/logger.ts) but was never actually registered — there
// was no HTTP access log at all, only whatever individual
// controllers/services happened to console.log. This gives every request a
// structured line (status, latency, correlation id) regardless of whether
// the handler logs anything itself.
morgan.token("id", (req) => (req as any).id ?? "-");
app.use(
  morgan(":id :method :url :status :res[content-length] - :response-time ms", {
    stream: morganStream,
  })
);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
        connectSrc: ["'self'", config.frontendUrl],
      },
    },
  })
);

app.use(
  cors({
    origin: (origin, callback) => {
      const allowedOrigins = getAllowedOrigins();

      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        callback(null, origin);
      } else {
        callback(new Error(`CORS blocked: ${origin}`));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    // X-Request-Id: LB/gateway hoặc FE có thể gửi để nối trace (requestId.middleware
    // đọc header này) — thiếu ở allowedHeaders thì preflight của browser sẽ chặn.
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-Request-Id",
    ],
    exposedHeaders: ["set-cookie", "X-Request-Id", "Idempotency-Replayed"],
  })
);

// Body JSON/form nhỏ gọn: upload file đi qua multer (multipart, tối đa 5MB), không
// qua đây. 10mb cho mọi route là bề mặt DoS (parse JSON lớn chặn event loop).
const BODY_LIMIT = process.env.BODY_LIMIT || "1mb";
app.use(express.json({ limit: BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: BODY_LIMIT }));
app.use(cookieParser());
// Số "hop" proxy đứng trước app (Nginx=1; Cloudflare+Nginx=2). Đặt sai thì req.ip
// (và mọi rate limit theo IP) sai. Hỗ trợ: số | true/false | danh sách CIDR.
const parseTrustProxy = (
  raw: string | undefined
): boolean | number | string => {
  if (raw === undefined || raw.trim() === "") return 1;
  if (/^\d+$/.test(raw.trim())) return Number(raw);
  if (raw === "true") return true;
  if (raw === "false") return false;
  return raw;
};
app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));

// Liveness: process còn sống (không phụ thuộc DB/Redis/MQ — tránh restart oan).
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

// Readiness: sẵn sàng nhận traffic? Kiểm tra DB + Redis + RabbitMQ, 503 khi đang
// shutdown. Chỉ trả trạng thái tổng, không lộ chi tiết hạ tầng.
const withTimeout = <T>(p: Promise<T>, ms = 2000): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });

app.get("/health/ready", async (_req, res) => {
  if (lifecycle.shuttingDown) {
    res.status(503).json({ status: "shutting_down" });
    return;
  }
  const checks = await Promise.allSettled([
    withTimeout(AppDataSource.query("SELECT 1")),
    withTimeout(redisClient.ping()),
    mqService.isConnected()
      ? Promise.resolve()
      : Promise.reject(new Error("mq not connected")),
  ]);
  const ok = checks.every((c) => c.status === "fulfilled");
  res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "degraded" });
});

// Global limiter cho toàn bộ /api/v1/*. Key theo IP (Redis store; limiter theo user
// nằm trong `protect`) và
// bỏ qua các route polling nhẹ — xem chi tiết & lý do trong
// rateLimiter.middleware.ts. Mount sau health check (uptime monitor không
// bị throttle) và trước các route cụ thể, nên các limiter chặt hơn
// (authLimiter, uploadLimiter, ...) vẫn áp dụng chồng lên cho endpoint cần
// ngưỡng thấp hơn mức chung.
app.use(API_PREFIX, apiLimiter);

// Swagger UI + /docs/openapi.json (bật/tắt qua DOCS_ENABLED, xem env.config.ts).
if (config.docs.enabled) {
  app.use(ROUTES.DOCS.BASE, docsRoutes);
  warnOpenApiProblems();
}

// Danh sách router nằm ở routes/index.ts (dùng chung với OpenAPI generator).
for (const { base, router } of apiRouters) {
  app.use(`${API_PREFIX}${base}`, recordMountBase, router);
}

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
