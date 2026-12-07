import amqplib, {
  Channel,
  ChannelModel,
  ConfirmChannel,
  Options,
} from "amqplib";
import { config } from "./../config/env.config";
import { logger } from "../utils/logger";
import { Gauge, Counter } from "prom-client";
import {
  mqHandlerDuration,
  mqMessages,
  mqPublish,
} from "../observability/metrics";
import { captureError } from "../observability/sentry";

export enum QueueName {
  GROUP_MESSAGE = "group.message",
  GROUP_NOTIFICATION = "group.notification",
  CHAT_MESSAGE = "chat.message",
}

export enum ExchangeName {
  GROUP_EVENTS = "group.events",
  CHAT_EVENTS = "chat.events",
}

/**
 * DLQ FIX: every queue now declares x-dead-letter-exchange pointing here.
 * Previously ch.nack(msg, false, false) (requeue=false, no DLX configured)
 * silently DISCARDED the message forever on any consumer error or after
 * exhausting delivery — no way to inspect/replay a poison message. Now a
 * nack with requeue=false is auto-routed here by RabbitMQ instead of
 * dropped, and DLQ_TTL lets an operator re-queue after fixing the bug
 * (messages expire back onto DLX_EXCHANGE -> original queue via CC/dead-letter
 * chaining is intentionally NOT set up automatically — replay is a manual,
 * reviewed action, not automatic, since the failure could be poison data).
 */
const DLX_EXCHANGE = "dead-letter.events";
const DLQ_NAME = "dead-letter.queue";
const retryQueueName = (queue: string): string => `${queue}.retry`;

/** Delivery attempts before we give up and route a message to the DLQ instead of requeueing. */
const MAX_DELIVERY_ATTEMPTS = 5;
/** Header đếm số lần xử lý thất bại — đi cùng message nên không mất khi restart và không phụ thuộc deliveryTag. */
const ATTEMPT_HEADER = "x-attempts";

export interface QueueMessage<T = unknown> {
  type: string;
  payload: T;
  timestamp: string;
  correlationId?: string;
}

const envMs = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Callback chạy sau MỖI lần kết nối lại thành công (vd đăng ký lại consumer). */
export type ReconnectedHandler = () => Promise<void>;

export class MessageQueueService {
  private connection: ChannelModel | null = null;
  private closing = false;
  private reconnecting = false;
  private reconnectedHandlers: ReconnectedHandler[] = [];
  private publishChannel: ConfirmChannel | null = null;
  private reconnectTimeout: NodeJS.Timeout | null = null;
  private isConnecting = false;
  private topologyReady = false;

  async connect(): Promise<void> {
    if (this.isConnecting || this.connection) return;
    this.isConnecting = true;

    try {
      const url = config.rmq.url;
      if (!url) throw new Error("RABBITMQ_URL is not set");

      this.connection = await amqplib.connect(url);
      this.publishChannel = await this.connection.createConfirmChannel();

      await this.setupExchangesAndQueues(this.publishChannel);
      this.topologyReady = true;

      this.isConnecting = false;
      console.log("Connected to RabbitMQ");

      this.attachListeners(this.connection);
      this.watchPublishChannel(this.publishChannel);
    } catch (error) {
      this.isConnecting = false;
      console.error("Failed to connect to RabbitMQ:", error);
      // Chỉ gọi reconnect() khi đang runtime (không phải startup).
      // Khi startup, connectWithRetry() tự handle retry — không schedule ngầm ở đây.
    }
  }

  async connectWithRetry(maxAttempts = 10, delayMs = 3000): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      this.connection = null;
      this.isConnecting = false;

      await this.connect();

      if (this.isConnected()) {
        // Đăng ký reconnect handler cho runtime sau khi startup thành công
        this.registerRuntimeReconnect();
        return;
      }
      if (attempt < maxAttempts) {
        console.log(
          `[MQ] Attempt ${attempt}/${maxAttempts} failed, retrying in ${delayMs}ms...`
        );
        await new Promise((res) => setTimeout(res, delayMs));
      }
    }

    throw new Error(`[MQ] Could not connect after ${maxAttempts} attempts`);
  }

  /**
   * Gọi sau khi startup connect thành công.
   * Override event handlers để dùng reconnect() (silent retry) thay vì throw.
   */

  private registerRuntimeReconnect(): void {
    if (!this.connection) return;
    this.connection.removeAllListeners("error");
    this.connection.removeAllListeners("close");
    this.attachListeners(this.connection);
  }

  /**
   * Gắn listener cho 1 connection cụ thể. Sự kiện từ một connection CŨ (đã bị
   * thay thế) bị bỏ qua — nếu không, 'error' + 'close' của kết nối cũ đến muộn
   * sẽ huỷ kết nối mới và kích hoạt reconnect thừa (đăng ký trùng consumer).
   */
  private attachListeners(conn: ChannelModel): void {
    conn.on("error", (err) => {
      console.error("RabbitMQ connection error:", err);
      if (this.connection === conn) this.reconnect();
    });
    conn.on("close", () => {
      if (this.connection !== conn) return; // kết nối cũ / đã xử lý
      console.warn("RabbitMQ connection closed. Reconnecting...");
      this.reconnect();
    });
  }

  /**
   * amqplib ném lỗi KHÔNG bắt được nếu channel phát 'error' mà không có
   * listener (có thể làm sập process). Channel publish chết riêng lẻ (kết nối
   * vẫn sống) được tạo lại tại chỗ thay vì để publish() thất bại mãi.
   */
  private watchPublishChannel(ch: ConfirmChannel): void {
    ch.on("error", (err) => {
      console.error("[MQ] publish channel error:", err);
    });
    // mandatory=true: message không route được tới queue nào sẽ bị broker trả lại.
    // Topology đã bind đủ nên hiếm khi xảy ra; nếu có thì phải thấy được ngay.
    ch.on("return", (msg) => {
      mqPublish.inc({ result: "unroutable" });
      logger.error("[MQ] message returned (unroutable)", {
        exchange: msg.fields.exchange,
        routingKey: msg.fields.routingKey,
      });
    });
    ch.on("close", () => {
      if (this.publishChannel !== ch || this.closing) return;
      this.publishChannel = null;
      const conn = this.connection;
      if (!conn) return; // mất cả kết nối: reconnect() lo
      conn
        .createConfirmChannel()
        .then((fresh) => {
          if (this.connection !== conn)
            return void fresh.close().catch(() => undefined);
          this.publishChannel = fresh;
          this.watchPublishChannel(fresh);
          console.warn("[MQ] publish channel recreated");
        })
        .catch(() => {
          if (this.connection === conn) this.reconnect();
        });
    });
  }

  /** Đăng ký việc cần làm lại sau mỗi lần kết nối lại (consumer của workers…). */
  onReconnected(handler: ReconnectedHandler): void {
    this.reconnectedHandlers.push(handler);
  }

  async createConsumerChannel(prefetch = 10): Promise<Channel> {
    if (!this.connection) throw new Error("MQ not connected");
    const ch = await this.connection.createChannel();

    if (!this.topologyReady) {
      await this.setupExchangesAndQueues(ch);
    }

    await ch.prefetch(prefetch);
    return ch;
  }

  private async setupExchangesAndQueues(ch: Channel): Promise<void> {
    const TTL = 24 * 60 * 60 * 1000;
    // DLQ messages kept much longer than live queues — they're for manual
    // inspection/replay by an operator, not routine traffic.
    const DLQ_TTL = 7 * 24 * 60 * 60 * 1000;

    await Promise.all([
      ch.assertExchange(ExchangeName.GROUP_EVENTS, "topic", { durable: true }),
      ch.assertExchange(ExchangeName.CHAT_EVENTS, "topic", { durable: true }),
      ch.assertExchange(DLX_EXCHANGE, "fanout", { durable: true }),
    ]);

    await ch.assertQueue(DLQ_NAME, {
      durable: true,
      arguments: { "x-message-ttl": DLQ_TTL },
    });
    await ch.bindQueue(DLQ_NAME, DLX_EXCHANGE, "");

    // Retry queue: message lỗi được chuyển vào đây, nằm đủ MQ_RETRY_DELAY_MS rồi
    // tự dead-letter (default exchange) về lại queue gốc. Bền vững (broker giữ),
    // khác với setTimeout trong RAM: process crash giữa chừng không mất message.
    const retryDelayMs = envMs("MQ_RETRY_DELAY_MS", 5000);
    await Promise.all(
      [
        QueueName.GROUP_MESSAGE,
        QueueName.GROUP_NOTIFICATION,
        QueueName.CHAT_MESSAGE,
      ].map((q) =>
        ch.assertQueue(retryQueueName(q), {
          durable: true,
          arguments: {
            "x-message-ttl": retryDelayMs,
            "x-dead-letter-exchange": "",
            "x-dead-letter-routing-key": q,
          },
        })
      )
    );

    const liveQueueArgs = {
      "x-message-ttl": TTL,
      "x-dead-letter-exchange": DLX_EXCHANGE,
    };

    await Promise.all([
      ch.assertQueue(QueueName.GROUP_MESSAGE, {
        durable: true,
        arguments: liveQueueArgs,
      }),
      ch.assertQueue(QueueName.GROUP_NOTIFICATION, {
        durable: true,
        arguments: liveQueueArgs,
      }),
      ch.assertQueue(QueueName.CHAT_MESSAGE, {
        durable: true,
        arguments: liveQueueArgs,
      }),
    ]);

    await Promise.all([
      ch.bindQueue(
        QueueName.GROUP_MESSAGE,
        ExchangeName.GROUP_EVENTS,
        "group.message.*"
      ),
      ch.bindQueue(
        QueueName.GROUP_NOTIFICATION,
        ExchangeName.GROUP_EVENTS,
        "group.notification.*"
      ),
      ch.bindQueue(
        QueueName.CHAT_MESSAGE,
        ExchangeName.CHAT_EVENTS,
        "chat.message.*"
      ),
    ]);
  }

  /**
   * Kết nối lại NHIỀU LẦN với backoff luỹ thừa (mặc định 5s → 30s) cho tới khi
   * thành công.
   *
   * BUG FIX: bản cũ chỉ thử đúng 1 lần sau 5s. `connect()` nuốt lỗi (không
   * throw) nên nếu RabbitMQ vẫn đang tắt ở lần thử đó thì KHÔNG còn lần thử
   * nào nữa — app không bao giờ tự nối lại dù RabbitMQ đã bật. Hệ quả với
   * outbox: event nằm mãi ở "channel not ready".
   */
  private reconnect(): void {
    this.connection = null;
    this.publishChannel = null;
    this.topologyReady = false;
    if (this.closing || this.reconnecting) return;
    this.reconnecting = true;
    this.scheduleReconnect(envMs("MQ_RECONNECT_BASE_MS", 5000), 1);
  }

  private scheduleReconnect(delayMs: number, attempt: number): void {
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    this.reconnectTimeout = setTimeout(async () => {
      if (this.closing) {
        this.reconnecting = false;
        return;
      }
      console.log(
        `Attempting to reconnect to RabbitMQ (attempt ${attempt})...`
      );
      this.isConnecting = false;
      await this.connect();

      if (!this.isConnected()) {
        mqReconnectAttempts.inc({ result: "failed" });
        const max = envMs("MQ_RECONNECT_MAX_MS", 30_000);
        this.scheduleReconnect(Math.min(delayMs * 2, max), attempt + 1);
        return;
      }

      mqReconnectAttempts.inc({ result: "success" });
      this.reconnecting = false;
      this.registerRuntimeReconnect();
      await this.runReconnectedHandlers();
    }, delayMs);
  }

  private async runReconnectedHandlers(): Promise<void> {
    const conn = this.connection;
    for (const handler of this.reconnectedHandlers) {
      try {
        await handler();
      } catch (error) {
        logger.error(
          "[MQ] reconnect handler failed, forcing another reconnect",
          {
            error: error instanceof Error ? error.message : String(error),
          }
        );
        // Đóng kết nối để 'close' kích hoạt reconnect() → chạy lại các handler.
        if (conn && this.connection === conn)
          await conn.close().catch(() => undefined);
        return;
      }
    }
  }

  /**
   * Publish có XÁC NHẬN của broker (publisher confirms): chỉ trả true khi RabbitMQ
   * đã ack message (và với queue durable + persistent thì đã ghi bền). Outbox relay
   * dựa vào giá trị này để quyết định `markPublished` — trước đây `true` chỉ có
   * nghĩa là "đã vào buffer của client", broker chết lúc đó là mất event.
   *
   * Lưu ý: nack/timeout xác nhận → false → relay retry → có thể trùng message,
   * nên consumer phải idempotent (đã có message.id để FE dedupe).
   */
  async publish<T>(
    exchange: ExchangeName,
    routingKey: string,
    payload: T
  ): Promise<boolean> {
    const message: QueueMessage<T> = {
      type: routingKey,
      payload,
      timestamp: new Date().toISOString(),
    };
    return this.publishConfirmed(
      (ch, cb) =>
        ch.publish(
          exchange,
          routingKey,
          Buffer.from(JSON.stringify(message)),
          {
            persistent: true,
            contentType: "application/json",
            mandatory: true,
          },
          cb
        ),
      routingKey
    );
  }

  /** Gửi thẳng vào 1 queue (dùng cho retry) và chờ broker xác nhận. */
  private sendToQueueConfirmed(
    queue: string,
    content: Buffer,
    options: Options.Publish
  ): Promise<boolean> {
    return this.publishConfirmed(
      (ch, cb) => ch.sendToQueue(queue, content, options, cb),
      queue
    );
  }

  private publishConfirmed(
    send: (ch: ConfirmChannel, cb: (err: unknown) => void) => unknown,
    label: string
  ): Promise<boolean> {
    const ch = this.publishChannel;
    if (!ch) {
      logger.warn(`[MQ] publish channel not ready: ${label}`);
      mqPublish.inc({ result: "not_ready" });
      return Promise.resolve(false);
    }
    const timeoutMs = envMs("MQ_CONFIRM_TIMEOUT_MS", 5000);

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean, result: string, error?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        mqPublish.inc({ result });
        if (error) {
          logger.error(`[MQ] publish failed: ${label}`, {
            error: error instanceof Error ? error.message : String(error),
          });
          captureError(error);
        }
        resolve(ok);
      };
      const timer = setTimeout(
        () =>
          finish(
            false,
            "confirm_timeout",
            new Error("publisher confirm timeout")
          ),
        timeoutMs
      );
      try {
        send(ch, (err) =>
          err ? finish(false, "nack", err) : finish(true, "ok")
        );
      } catch (error) {
        finish(false, "error", error);
      }
    });
  }

  /**
   * Retry có giới hạn, KHÔNG dùng nack(requeue=true) (poison message sẽ chặn
   * đầu hàng đợi). Message lỗi được ack rồi publish lại sau backoff, và số lần
   * thử nằm trong header `x-attempts` của chính message.
   *
   * BUG FIX: bản cũ đếm theo `messageId || deliveryTag`. Publisher không đặt
   * messageId, còn deliveryTag đổi sau MỖI lần publish lại → bộ đếm luôn = 1,
   * message lỗi không bao giờ tới DLQ (retry vô hạn mỗi ~2s) và Map đếm rò rỉ
   * theo từng lần lỗi. Header đi cùng message nên đếm đúng, sống qua restart.
   */
  async consume<T>(
    queue: QueueName,
    handler: (msg: QueueMessage<T>) => Promise<void>
  ): Promise<void> {
    const ch = await this.createConsumerChannel(10);

    await ch.consume(queue, async (msg) => {
      if (!msg) return;
      const stop = mqHandlerDuration.startTimer({ queue });

      try {
        const content: QueueMessage<T> = JSON.parse(msg.content.toString());
        await handler(content);
        ch.ack(msg);
        mqMessages.inc({ queue, result: "ok" });
      } catch (error) {
        const previous = Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 0);
        const attempts = (Number.isFinite(previous) ? previous : 0) + 1;
        logger.error(`[MQ] Error processing message from ${queue}`, {
          error: error instanceof Error ? error.message : error,
          attempts,
        });

        if (attempts >= MAX_DELIVERY_ATTEMPTS) {
          // Hết lượt: requeue=false → RabbitMQ chuyển sang DLQ theo x-dead-letter-exchange.
          logger.error(
            `[MQ] ${queue} message exceeded ${MAX_DELIVERY_ATTEMPTS} attempts, routing to DLQ`
          );
          mqMessages.inc({ queue, result: "dead" });
          captureError(error);
          ch.nack(msg, false, false);
        } else {
          // Chuyển sang retry queue (có xác nhận của broker) RỒI MỚI ack bản gốc:
          // crash giữa 2 bước chỉ gây trùng, không bao giờ mất message.
          const parked = await this.sendToQueueConfirmed(
            retryQueueName(queue),
            msg.content,
            {
              persistent: true,
              contentType: msg.properties.contentType,
              headers: {
                ...msg.properties.headers,
                [ATTEMPT_HEADER]: attempts,
              },
            }
          );
          if (parked) {
            mqMessages.inc({ queue, result: "retry" });
            ch.ack(msg);
          } else {
            // Không gửi được vào retry queue (MQ đang chập chờn): trả lại queue gốc.
            mqMessages.inc({ queue, result: "retry_requeued" });
            ch.nack(msg, false, true);
          }
        }
      } finally {
        stop();
      }
    });
  }

  async close(): Promise<void> {
    try {
      this.closing = true; // chặn reconnect do chính việc đóng kết nối gây ra
      if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
      await this.publishChannel?.close();
      await this.connection?.close();
      console.log("RabbitMQ connection closed gracefully");
    } catch (err) {
      console.error("Error closing RabbitMQ connection:", err);
    }
  }

  isConnected(): boolean {
    return this.connection !== null && this.publishChannel !== null;
  }
}

export const mqService = new MessageQueueService();

const mqReconnectAttempts = new Counter({
  name: "jobportal_mq_reconnect_attempts_total",
  help: "Số lần thử kết nối lại RabbitMQ theo kết quả",
  labelNames: ["result"] as const,
});

// 1 = đang kết nối (có publish channel), 0 = mất kết nối. Nên cảnh báo khi == 0 kéo dài.
new Gauge({
  name: "jobportal_mq_connected",
  help: "RabbitMQ đang kết nối (1) hay không (0)",
  collect() {
    this.set(mqService.isConnected() ? 1 : 0);
  },
});
