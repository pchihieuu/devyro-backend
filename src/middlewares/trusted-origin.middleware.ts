import { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../utils/errors";
import { getAllowedOrigins } from "../utils/origins.util";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Chống CSRF cho endpoint xác thực bằng COOKIE (refresh/logout, cookie
 * SameSite=None nên trình duyệt gửi cookie từ site lạ). CORS chỉ chặn việc ĐỌC
 * response, không chặn request đã gửi đi. Trình duyệt luôn gửi `Origin` với POST
 * cross-site → so với danh sách cho phép. Client không phải trình duyệt (mobile,
 * server-side, curl) không có Origin → cho qua (không có cookie của nạn nhân).
 */
export const requireTrustedOrigin = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (origin) {
    return getAllowedOrigins().includes(origin)
      ? next()
      : next(new ForbiddenError("Untrusted origin"));
  }
  if (req.headers["sec-fetch-site"] === "cross-site") {
    return next(new ForbiddenError("Untrusted origin"));
  }
  next();
};
