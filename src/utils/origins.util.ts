import { config } from "../config/env.config";

/** "https://a.com, https://b.com/" → ["https://a.com", "https://b.com"] */
export const parseOrigins = (raw: string): string[] =>
  raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

/** Danh sách origin được phép — dùng chung cho HTTP CORS, Socket.IO và kiểm tra CSRF. */
export const getAllowedOrigins = (): string[] =>
  parseOrigins(config.cors.origin);
