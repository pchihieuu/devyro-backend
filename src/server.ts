import dotenv from "dotenv";
dotenv.config();

// Sentry PHẢI init trước khi require express/pg/ioredis để auto-instrumentation
// gắn được. No-op nếu không đặt SENTRY_DSN.
// OTel PHẢI đứng đầu tiên (patch http/express/pg/ioredis), rồi tới Sentry.
import { shutdownTracing } from "./observability/tracing";
import { captureError, flushSentry } from "./observability/sentry";
import "reflect-metadata";
import app from "./app";
import {
  closeDatabase,
  initializeDatabase,
} from "./config/database.initializer";
import {
  initializeWebSocket,
  getWebSocketService,
} from "./services/websocket.service";
import { redisClient } from "./config/redis.config";
import { lifecycle } from "./lifecycle";
import { mqService } from "./services/message-queue.service";
import { startAllWorkers } from "./workers/chat";
import { outboxRelay } from "./workers/outbox-relay";
import { createServer } from "http";
import { setupScheduledJobs } from "./jobs/scheduledJobs";

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);

// Nằm sau Nginx/LB (idle timeout thường 60s): keep-alive của Node phải DÀI HƠN,
// nếu không Node đóng socket trước LB → 502 ngẫu nhiên. headersTimeout > keepAlive.
httpServer.keepAliveTimeout =
  Number(process.env.KEEP_ALIVE_TIMEOUT_MS) || 65_000;
httpServer.headersTimeout = httpServer.keepAliveTimeout + 1_000;

const startServer = async () => {
  try {
    await initializeDatabase();
    console.log("Database initialized");

    // 2. Kết nối RabbitMQ — phải xong trước khi start workers
    await mqService.connectWithRetry(10, 3000);
    console.log("RabbitMQ connected");

    // 3. WebSocket service — workers cần getWebSocketService()
    initializeWebSocket(httpServer);
    console.log("WebSocket initialized");

    // 4. Start tất cả consumer workers
    await startAllWorkers();

    // 4b. Outbox relay — publish các event đã commit (vd tin nhắn group) ra MQ.
    // Phải sau khi MQ + workers sẵn sàng.
    outboxRelay.start();

    // 5. Scheduled jobs
    setupScheduledJobs();

    // 6. Start HTTP server
    httpServer.listen(PORT, () => {
      console.log(`🚀 Server is running on port ${PORT}`);
    });

    // Graceful shutdown. Thứ tự quan trọng:
    //  1. readiness → 503 (LB ngừng route), ngừng nhận kết nối mới
    //  2. dừng outbox relay (đợi vòng đang publish xong)
    //  3. đóng Socket.IO (ngắt websocket — nếu không httpServer.close() chờ mãi)
    //  4. đóng MQ → DB → Redis, flush Sentry/OTel
    let shuttingDown = false;
    const gracefulShutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      lifecycle.shuttingDown = true;
      console.log(`\nReceived ${signal}. Shutting down gracefully...`);

      const forceMs = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 25_000;
      setTimeout(() => {
        console.error("Forced shutdown after timeout");
        process.exit(1);
      }, forceMs).unref();

      try {
        // Cho LB thời gian thấy readiness 503 trước khi ngắt (đặt >0 khi có LB).
        const drainMs = Number(process.env.SHUTDOWN_DRAIN_MS) || 0;
        if (drainMs > 0) await new Promise((r) => setTimeout(r, drainMs));

        const httpClosed = new Promise<void>((resolve) =>
          httpServer.close(() => resolve())
        );
        httpServer.closeIdleConnections?.();

        await outboxRelay.stop();
        await getWebSocketService().close();
        await httpClosed;
        console.log("HTTP server closed.");

        await mqService.close();
        await closeDatabase();
        await redisClient.quit().catch(() => undefined);
        await flushSentry();
        await shutdownTracing();
        console.log("Shutdown complete.");
        process.exit(0);
      } catch (error) {
        console.error("Error during shutdown:", error);
        process.exit(1);
      }
    };

    process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => void gracefulShutdown("SIGINT"));

    // Promise bị bỏ quên: log + báo Sentry, process vẫn chạy.
    process.on("unhandledRejection", (reason) => {
      console.error("Unhandled Rejection:", reason);
      captureError(reason);
    });

    // Exception không bắt được: state process không còn đáng tin → báo lỗi,
    // flush rồi thoát để orchestrator (Docker/Render) khởi động lại sạch.
    process.on("uncaughtException", (error) => {
      console.error("Uncaught Exception:", error);
      captureError(error);
      void flushSentry()
        .catch(() => undefined)
        .finally(() => process.exit(1));
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();
