import multer, { FileFilterCallback } from "multer";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { BadRequestError } from "../utils/errors";
import { detectFileType, normalizeMime } from "../utils/file-signature.util";

const storage = multer.memoryStorage();

const fileFilter = (
  req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
): void => {
  const allowedTypes = [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "application/pdf",
  ];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new BadRequestError(
        "Only .jpeg, .jpg, .png, and .pdf formats are allowed"
      )
    );
  }
};

export const multerUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 1,
  },
});

/**
 * Chạy SAU multer: đối chiếu nội dung thật (magic bytes) với MIME khai báo.
 * Khớp → ghi đè `file.mimetype` bằng giá trị đã xác thực để mọi service phía sau
 * (upload.service, Cloudinary) dựa trên loại file thật. Lệch/không nhận diện được → 400.
 */
export const verifyFileSignature: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  const files: Express.Multer.File[] = req.file
    ? [req.file]
    : Array.isArray(req.files)
      ? req.files
      : Object.values(req.files ?? {}).flat();

  for (const file of files) {
    const detected = detectFileType(file.buffer);
    if (!detected || detected !== normalizeMime(file.mimetype)) {
      next(
        new BadRequestError("File content does not match its declared type")
      );
      return;
    }
    file.mimetype = detected;
  }
  next();
};

/**
 * Giữ nguyên cách dùng `upload.single("field")` ở các route, nhưng mỗi lần dùng
 * đều đi kèm bước kiểm tra magic bytes (Express nhận mảng middleware).
 */
const upload = {
  single: (field: string): RequestHandler[] => [
    multerUpload.single(field),
    verifyFileSignature,
  ],
};

export default upload;
