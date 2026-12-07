import { markAdminOnly } from "../openapi/markers";
import { Request, Response, NextFunction } from "express";
import { UserRole } from "../entities/User.entity";
import { HTTP_STATUS } from "../constants/httpStatus";
import { ApiResponse } from "../utils/api-response";
import { audit } from "../utils/audit.util";

export const adminOnly = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user || req.user.role !== UserRole.ADMIN) {
    ApiResponse.error(
      res,
      HTTP_STATUS.FORBIDDEN,
      "Access denied. Admin only.",
      { requestId: req.id }
    );
    return;
  }
  // Chỉ audit thao tác ghi; đọc dữ liệu quản trị không cần.
  if (req.method !== "GET") {
    audit("admin.action", {
      actorId: req.user.id,
      ip: req.ip,
      meta: { method: req.method, path: req.originalUrl.split("?")[0] },
    });
  }
  next();
};

markAdminOnly(adminOnly);
