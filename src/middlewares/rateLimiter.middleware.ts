import { markRateLimiter } from "../openapi/markers";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redisClient } from "../config/redis.config";
import { HTTP_STATUS, HTTP_MESSAGE } from "../constants/httpStatus";
import { Request } from "express";

/**
 * IP client ĐÃ XÁC THỰC bởi Express (`trust proxy` = 1 hop trong app.ts).
 * Bản cũ đọc thẳng header X-Forwarded-For do client tự gửi → đổi header là
 * đổi key, qua mặt mọi limiter theo IP. IPv6 được gom theo /56 (ipKeyGenerator)
 * để 1 máy không né limit bằng cách xoay địa chỉ trong cùng dải.
 */
const getClientIp = (req: Request): string =>
  ipKeyGenerator(req.ip ?? req.socket?.remoteAddress ?? "unknown");

/**
 * Store dùng chung qua Redis: đếm chính xác khi chạy nhiều instance và không
 * mất bộ đếm khi restart. Redis lỗi → express-rate-limit fail-open (passOnStoreError)
 * để Redis sập không kéo sập cả API.
 */
const redisStore = (prefix: string) =>
  new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args: string[]) =>
      redisClient.call(args[0], ...args.slice(1)) as Promise<any>,
  });

// Các route polling nhẹ (bell/badge/session-check) được gọi lặp lại theo
// interval hoặc mỗi lần socket reconnect — không phải hành vi bất thường,
// nên loại khỏi apiLimiter global và để tự chịu tải riêng (hoặc limiter
// riêng nhẹ hơn nếu cần sau này). req.path ở đây đã tương đối so với
// API_PREFIX (vd "/auth/me", "/notifications/unread-count").
const LIGHT_POLLING_PATHS = [
  "/auth/me",
  "/notifications/unread-count",
  "/chat/unread-count",
];

const isLightPollingRoute = (req: Request): boolean =>
  LIGHT_POLLING_PATHS.some((p) => req.path === p);

// General API rate limiter
//
// FIX: trước đây key theo IP (default) với max=100/15 phút — quá thấp so với
// pattern thực tế của app (socket reconnect + polling định kỳ có thể bắn
// 8-10 request/phút CHO MỖI user). Nhiều user sau NAT/proxy dùng chung IP
// càng dễ cộng dồn chạm ngưỡng. Đổi sang:
//  - keyGenerator theo user id (decode JWT, không cần verify — chỉ dùng để
//    phân nhóm rate-limit, không phải quyết định auth) khi đã đăng nhập,
//    fallback về IP cho request chưa auth.
//  - Nới max lên mức đủ chịu được polling/reconnect bình thường của 1 user,
//    vẫn đủ chặn abuse thật sự.
//  - Bỏ qua các route polling nhẹ đã liệt kê ở trên.
// Global limiter chạy TRƯỚC `protect` nên chưa có user đã xác thực — chỉ key
// theo IP. (Bản cũ key theo `decodeToken` không verify chữ ký: kẻ tấn công tạo
// token giả mang id của nạn nhân để làm cạn quota của họ, hoặc đổi id để né.)
// Ngưỡng nới vì nhiều user có thể chung IP (NAT/văn phòng); giới hạn chặt theo
// từng user dùng `userLimiter` bên dưới, gắn SAU `protect`.
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  keyGenerator: (req: Request): string => `api:ip:${getClientIp(req)}`,
  store: redisStore("api"),
  passOnStoreError: true,
  skip: isLightPollingRoute,
  message: { success: false, message: HTTP_MESSAGE.TOO_MANY_REQUESTS },
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Limiter theo user ĐÃ XÁC THỰC (mount sau `protect`). Chưa auth thì rơi về IP.
export const userLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600, // ~40 req/phút/user trung bình
  keyGenerator: (req: Request): string =>
    req.user?.id ? `user:${req.user.id}` : `ip:${getClientIp(req)}`,
  store: redisStore("user"),
  passOnStoreError: true,
  skip: isLightPollingRoute,
  message: { success: false, message: HTTP_MESSAGE.TOO_MANY_REQUESTS },
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Auth endpoints rate limiter - login, register, forgot password
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "development" ? 10000 : 5,
  keyGenerator: (req: Request): string => `auth:ip:${getClientIp(req)}`,
  store: redisStore("auth"),
  passOnStoreError: true,
  message: {
    success: false,
    message: "Too many authentication attempts, please try again later",
  },
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Refresh token limiter
export const refreshTokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  // Refresh cookie chưa được verify ở bước này → không tin id trong đó, key theo IP.
  keyGenerator: (req: Request): string => `refresh:ip:${getClientIp(req)}`,
  store: redisStore("refresh"),
  passOnStoreError: true,
  message: {
    success: false,
    message: "Too many token refresh attempts, please try again later",
  },
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Public upload limiter
export const publicUploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req: Request): string => {
    return `public-upload:ip:${getClientIp(req)}`;
  },
  store: redisStore("public-upload"),
  passOnStoreError: true,
  message: {
    success: false,
    message: "Too many file uploads, please try again later",
  },
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// File upload rate limiter
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req: Request): string => {
    if (req.user?.id) return `upload:userId:${req.user.id}`;
    return `upload:ip:${getClientIp(req)}`;
  },
  store: redisStore("upload"),
  passOnStoreError: true,
  message: {
    success: false,
    message: "Too many file uploads, please try again later",
  },
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Job creation rate limiter
export const jobCreationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req: Request): string => {
    if (req.user?.id) return `job:userId:${req.user.id}`;
    return `job:ip:${getClientIp(req)}`;
  },
  store: redisStore("job"),
  passOnStoreError: true,
  message: {
    success: false,
    message: "Too many job posts, please try again later",
  },
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
});

// Cho OpenAPI generator: route nào gắn limiter nào sẽ có response 429 + ghi chú.
Object.entries({
  authLimiter,
  userLimiter,
  refreshTokenLimiter,
  publicUploadLimiter,
  uploadLimiter,
  jobCreationLimiter,
}).forEach(([name, limiter]) => markRateLimiter(limiter, name));
