/**
 * Nhận diện loại file bằng "magic bytes" (nội dung thật), không tin `mimetype`
 * do client tự khai trong multipart (đổi đuôi/Content-Type là qua mặt được).
 */
export type DetectedFileType = "image/jpeg" | "image/png" | "application/pdf";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export const detectFileType = (buf: Buffer): DetectedFileType | null => {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE))
    return "image/png";
  // Đặc tả PDF cho phép header nằm trong 1024 byte đầu.
  if (buf.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  return null;
};

/** `image/jpg` không phải MIME chuẩn nhưng client hay gửi: coi như image/jpeg. */
export const normalizeMime = (mime: string): string =>
  mime === "image/jpg" ? "image/jpeg" : mime;
