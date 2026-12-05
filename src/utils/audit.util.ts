import { logger } from "./logger";

export interface AuditData {
  actorId?: string;
  targetId?: string;
  ip?: string;
  outcome?: "success" | "failure";
  meta?: Record<string, unknown>;
}

/** a***@example.com — đủ để điều tra, không lưu email đầy đủ vào log. */
export const maskEmail = (email: unknown): string | undefined => {
  if (typeof email !== "string" || !email.includes("@")) return undefined;
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}***@${domain}`;
};

/**
 * Audit log cho thao tác nhạy cảm (đăng nhập, đăng xuất mọi thiết bị, đổi mật
 * khẩu, thao tác admin). Ra cùng luồng log JSON với cờ `audit: true` để Loki/ELK
 * lọc riêng và giữ lâu hơn log thường. Tuyệt đối không đưa mật khẩu/token vào `meta`.
 */
export const audit = (event: string, data: AuditData = {}): void => {
  logger.info(`audit: ${event}`, {
    audit: true,
    event,
    outcome: data.outcome ?? "success",
    actorId: data.actorId,
    targetId: data.targetId,
    ip: data.ip,
    ...(data.meta ? { meta: data.meta } : {}),
  });
};
