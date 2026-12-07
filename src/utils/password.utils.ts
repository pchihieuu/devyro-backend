import * as bcryptjs from "bcryptjs";

interface BcryptLike {
  hash(password: string, rounds: number): Promise<string>;
  compare(password: string, hash: string): Promise<boolean>;
}

/**
 * Ưu tiên `bcrypt` native (chạy trên threadpool của libuv): bcryptjs là JavaScript thuần
 * chạy NGAY TRÊN event loop — đo thực tế, 16 đăng nhập đồng thời chặn event loop 1,2 giây
 * (mọi request khác đứng im), còn native chỉ trễ tối đa ~13ms. Hash của hai thư viện tương
 * thích hai chiều ($2a$/$2b$), nên không cần migrate mật khẩu cũ.
 * Không tải được binary (nền tảng lạ) → rơi về bcryptjs và cảnh báo, không làm sập app.
 */
const loadBcrypt = (): { impl: BcryptLike; native: boolean } => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return { impl: require("bcrypt") as BcryptLike, native: true };
  } catch (error) {
    console.warn(
      "[password] không tải được bcrypt native, dùng bcryptjs (chậm hơn, chạy trên event loop):",
      error instanceof Error ? error.message : error
    );
    return { impl: bcryptjs as unknown as BcryptLike, native: false };
  }
};

const { impl: bcrypt, native: usingNativeBcrypt } = loadBcrypt();

export class PasswordUtils {
  private static readonly SALT_ROUNDS = 10;

  /** true nếu đang dùng bcrypt native (false = bcryptjs dự phòng). */
  static readonly isNative = usingNativeBcrypt;

  /**
   * Hash password
   */
  static async hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.SALT_ROUNDS);
  }

  /**
   * Compare password with hash
   */
  static async compare(
    candidatePassword: string,
    hashedPassword: string
  ): Promise<boolean> {
    return bcrypt.compare(candidatePassword, hashedPassword);
  }

  /**
   * Check if password is already hashed
   */
  static isHashed(password: string): boolean {
    return password.startsWith("$2a$") || password.startsWith("$2b$");
  }
}
