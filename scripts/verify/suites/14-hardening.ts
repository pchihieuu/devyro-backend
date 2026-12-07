import jwt from "jsonwebtoken";
import type { Request } from "express";
import type { SuiteFn } from "../types";
import { fakeRes } from "../harness";
import { detectFileType } from "../../../src/utils/file-signature.util";
import { parseOrigins } from "../../../src/utils/origins.util";
import { verifyFileSignature } from "../../../src/middlewares/upload.middleware";
import { requireTrustedOrigin } from "../../../src/middlewares/trusted-origin.middleware";
import { verifyAccessToken } from "../../../src/utils/token.utils";
import { config } from "../../../src/config/env.config";
import { maskEmail } from "../../../src/utils/audit.util";

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n");
const EXE = Buffer.from("MZ\x90\x00\x03\x00\x00\x00");

/** Chạy middleware (đồng bộ) và trả về lỗi truyền qua next(), nếu có. */
const runMw = (mw: (...a: any[]) => void, req: Partial<Request>): unknown => {
  let err: unknown = undefined;
  let called = false;
  mw(req, fakeRes(), (e?: unknown) => {
    called = true;
    err = e;
  });
  return called ? err ?? null : "not-called";
};

export const run: SuiteFn = async (t) => {
  // ── magic bytes ──
  t.eq(detectFileType(PNG), "image/png", "PNG nhận diện bằng magic bytes");
  t.eq(detectFileType(JPG), "image/jpeg", "JPEG nhận diện bằng magic bytes");
  t.eq(
    detectFileType(PDF),
    "application/pdf",
    "PDF nhận diện bằng header %PDF-"
  );
  t.eq(
    detectFileType(EXE),
    null,
    "file thực thi giả đuôi ảnh → không nhận diện"
  );
  t.eq(detectFileType(Buffer.alloc(0)), null, "buffer rỗng → null");

  const file = (buffer: Buffer, mimetype: string) =>
    ({ file: { buffer, mimetype } } as unknown as Partial<Request>);
  t.eq(
    runMw(verifyFileSignature, file(PNG, "image/png")),
    null,
    "PNG khai đúng → cho qua"
  );
  t.eq(
    runMw(verifyFileSignature, file(JPG, "image/jpg")),
    null,
    "image/jpg được chuẩn hoá về image/jpeg"
  );
  const lie = runMw(verifyFileSignature, file(EXE, "image/png")) as {
    statusCode?: number;
  };
  t.eq(lie?.statusCode, 400, "EXE khai image/png → 400");
  const mismatch = runMw(verifyFileSignature, file(PDF, "image/png")) as {
    statusCode?: number;
  };
  t.eq(mismatch?.statusCode, 400, "PDF khai image/png → 400 (lệch loại)");
  const fixed = file(JPG, "image/jpg");
  runMw(verifyFileSignature, fixed);
  t.eq(
    (fixed.file as any).mimetype,
    "image/jpeg",
    "mimetype được ghi đè bằng loại đã xác thực"
  );
  t.eq(
    runMw(verifyFileSignature, {} as Partial<Request>),
    null,
    "không có file → cho qua (upload tuỳ chọn)"
  );

  // ── origins & CSRF ──
  t.eq(
    parseOrigins("https://a.com, https://b.com/ ,"),
    ["https://a.com", "https://b.com"],
    "parseOrigins: tách dấu phẩy, bỏ khoảng trắng và '/' cuối"
  );
  const allowed = parseOrigins(config.cors.origin)[0];
  const req = (method: string, headers: Record<string, string>) =>
    ({ method, headers } as unknown as Partial<Request>);
  t.eq(
    runMw(requireTrustedOrigin, req("POST", { origin: allowed })),
    null,
    "POST từ origin được phép → qua"
  );
  t.eq(
    (
      runMw(
        requireTrustedOrigin,
        req("POST", { origin: "https://evil.example" })
      ) as any
    )?.statusCode,
    403,
    "POST từ origin lạ → 403"
  );
  t.eq(
    (runMw(requireTrustedOrigin, req("POST", { origin: "null" })) as any)
      ?.statusCode,
    403,
    "Origin: null (iframe sandbox) → 403"
  );
  t.eq(
    (
      runMw(
        requireTrustedOrigin,
        req("POST", { "sec-fetch-site": "cross-site" })
      ) as any
    )?.statusCode,
    403,
    "không có Origin nhưng Sec-Fetch-Site=cross-site → 403"
  );
  t.eq(
    runMw(requireTrustedOrigin, req("POST", {})),
    null,
    "client không phải trình duyệt (không Origin) → qua"
  );
  t.eq(
    runMw(requireTrustedOrigin, req("GET", { origin: "https://evil.example" })),
    null,
    "GET không bị kiểm tra"
  );

  // ── JWT pin thuật toán ──
  const base = { id: "u1", email: "a@b.c", role: "candidate" };
  t.eq(
    verifyAccessToken(jwt.sign(base, config.jwt.secret, { algorithm: "HS256" }))
      .id,
    "u1",
    "token HS256 hợp lệ được chấp nhận"
  );
  await t.rejects(
    async () =>
      verifyAccessToken(
        jwt.sign(base, config.jwt.secret, { algorithm: "HS512" })
      ),
    (e) => (e as Error).message === "TOKEN_INVALID",
    "token HS512 (cùng secret) bị từ chối vì đã pin HS256"
  );
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString(
    "base64url"
  )}.${Buffer.from(JSON.stringify(base)).toString("base64url")}.`;
  await t.rejects(
    async () => verifyAccessToken(none),
    (e) => (e as Error).message === "TOKEN_INVALID",
    "token alg=none bị từ chối"
  );

  // ── audit ──
  t.eq(
    maskEmail("hieu@example.com"),
    "h***@example.com",
    "maskEmail che phần tên"
  );
  t.eq(maskEmail(undefined), undefined, "maskEmail không có email → undefined");
};
