import { createHash } from "crypto";
import type Redis from "ioredis";
import { redisClient } from "../config/redis.config";
import { cacheEvents } from "../observability/metrics";
import { logger } from "../utils/logger";

/**
 * Cache-aside dùng chung (Redis), thiết kế để KHÔNG BAO GIỜ làm API tệ hơn khi không có cache:
 *
 *  - Redis lỗi/chậm → bỏ qua cache và gọi thẳng `loader` (timeout mỗi thao tác `CACHE_OP_TIMEOUT_MS`,
 *    mặc định 150ms). Sau 3 lần lỗi liên tiếp, "cầu dao" mở 10 giây: không chạm Redis nữa,
 *    tránh dồn request chờ timeout.
 *  - Single-flight: nhiều request cùng miss một key đồng thời chỉ chạy `loader` một lần
 *    (chống cache stampede trong 1 process).
 *  - TTL có jitter ±10%: các key tạo cùng lúc không hết hạn cùng lúc.
 *  - Vô hiệu hoá theo *namespace* bằng "epoch": key chứa epoch hiện tại của namespace; `invalidate`
 *    chỉ INCR epoch (O(1), không SCAN/DEL) nên mọi key cũ tự mồ côi và hết hạn theo TTL.
 *    Epoch được nhớ trong process 2 giây → thêm ~0,5 GET/giây/namespace, và các instance khác
 *    thấy invalidate trong vòng ≤ 2 giây.
 *  - Không cache lỗi; không cache `undefined`.
 *
 * Chỉ cache dữ liệu JSON-serializable và KHÔNG phụ thuộc người dùng (hoặc đưa userId vào key).
 * Tắt toàn bộ bằng CACHE_ENABLED=false.
 */
const PREFIX = "cache:";
const EPOCH_MEMO_MS = 2_000;
const BREAKER_THRESHOLD = 3;
const BREAKER_OPEN_MS = 10_000;

const opTimeoutMs = (): number =>
  Number(process.env.CACHE_OP_TIMEOUT_MS) || 150;

/** JSON ổn định: sắp xếp khoá object (mảng giữ nguyên thứ tự) để cùng nội dung → cùng key. */
export const stableStringify = (value: unknown): string =>
  JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : 1
          )
        )
      : v
  );

export class CacheService {
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly epochs = new Map<string, { value: string; at: number }>();
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly redis: Pick<Redis, "get" | "set" | "incr"> = redisClient,
    private readonly enabled: boolean = process.env.CACHE_ENABLED !== "false"
  ) {}

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("cache op timeout")),
        opTimeoutMs()
      );
      promise.then(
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
  }

  private recordSuccess(): void {
    this.failures = 0;
  }

  private recordFailure(namespace: string, error: unknown): void {
    cacheEvents.inc({ namespace, result: "error" });
    this.failures += 1;
    if (this.failures >= BREAKER_THRESHOLD) {
      this.failures = 0;
      this.openUntil = Date.now() + BREAKER_OPEN_MS;
      logger.warn(
        `[cache] Redis lỗi liên tiếp, bỏ qua cache ${BREAKER_OPEN_MS / 1000}s`,
        {
          error: error instanceof Error ? error.message : String(error),
        }
      );
    }
  }

  private isAvailable(): boolean {
    return this.enabled && Date.now() >= this.openUntil;
  }

  private async epoch(namespace: string): Promise<string> {
    const memo = this.epochs.get(namespace);
    if (memo && Date.now() - memo.at < EPOCH_MEMO_MS) return memo.value;
    const value =
      (await this.withTimeout(this.redis.get(`${PREFIX}epoch:${namespace}`))) ??
      "0";
    this.epochs.set(namespace, { value, at: Date.now() });
    return value;
  }

  async getOrSet<T>(
    namespace: string,
    keyParts: unknown,
    ttlSeconds: number,
    loader: () => Promise<T>
  ): Promise<T> {
    if (!this.isAvailable()) {
      cacheEvents.inc({ namespace, result: "bypass" });
      return loader();
    }

    let key: string;
    try {
      const epoch = await this.epoch(namespace);
      const digest = createHash("sha1")
        .update(stableStringify(keyParts) ?? "")
        .digest("hex");
      key = `${PREFIX}${namespace}:${epoch}:${digest}`;
      const raw = await this.withTimeout(this.redis.get(key));
      this.recordSuccess();
      if (raw !== null) {
        try {
          const value = JSON.parse(raw) as T;
          cacheEvents.inc({ namespace, result: "hit" });
          return value;
        } catch {
          /* dữ liệu hỏng → coi như miss */
        }
      }
    } catch (error) {
      this.recordFailure(namespace, error);
      return loader();
    }

    cacheEvents.inc({ namespace, result: "miss" });
    const pending = this.inflight.get(key);
    if (pending) {
      cacheEvents.inc({ namespace, result: "coalesced" });
      return pending as Promise<T>;
    }

    const promise = (async () => {
      const value = await loader();
      void this.store(namespace, key, value, ttlSeconds);
      return value;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  private async store(
    namespace: string,
    key: string,
    value: unknown,
    ttlSeconds: number
  ): Promise<void> {
    const payload = JSON.stringify(value);
    if (payload === undefined) return;
    const jittered = Math.max(
      1,
      Math.round(ttlSeconds * (0.9 + Math.random() * 0.2))
    );
    try {
      await this.withTimeout(this.redis.set(key, payload, "EX", jittered));
      this.recordSuccess();
    } catch (error) {
      this.recordFailure(namespace, error);
    }
  }

  /**
   * Vô hiệu hoá MỌI key của namespace (tăng epoch). Lỗi Redis chỉ được log: dữ liệu cũ sẽ tự
   * hết hạn theo TTL, không để một lần invalidate hỏng làm hỏng request ghi.
   */
  async invalidate(namespace: string): Promise<void> {
    if (!this.enabled) return;
    try {
      const next = await this.withTimeout(
        this.redis.incr(`${PREFIX}epoch:${namespace}`)
      );
      this.epochs.set(namespace, { value: String(next), at: Date.now() });
    } catch (error) {
      this.epochs.delete(namespace);
      logger.warn(`[cache] invalidate("${namespace}") thất bại, chờ TTL`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export const cache = new CacheService();
