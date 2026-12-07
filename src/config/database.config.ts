import { DataSource, DataSourceOptions } from "typeorm";
import { config } from "./env.config";
import { User } from "../entities/User.entity";
import { Job } from "../entities/Job.entity";
import { Application } from "../entities/Application.entity";
import { SavedJob } from "../entities/SavedJob.entity";
import { Analytics } from "../entities/Analytics.entity";
import { Company } from "../entities/Company.entity";
import { Notification } from "../entities/Notification.entity";
import { PasswordResetToken } from "../entities/Passwordresettoken.entity";
import { Message } from "../entities/Message.entity";
import { Conversation } from "../entities/Conversation.entity";
import { BlogCategory } from "../entities/BlogCategory.entity";
import { BlogPost } from "../entities/BlogPost.entity";
import { BlogPostView } from "../entities/BlogPostView.entity";
import { BlogTag } from "../entities/BlogTag.entity";
import { Group } from "../entities/Group.entity";
import { GroupMember } from "../entities/GroupMember.entity";
import { GroupMessage } from "../entities/GroupMessage.entity";
import { GroupMessageSeen } from "../entities/GroupMessageSeen.entity";
import { OutboxEvent } from "../entities/OutboxEvent.entity";

const isProduction = config.nodeEnv === "production";

const parsePositiveInt = (
  value: string | undefined,
  fallback: number
): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// App chạy bình thường: 30s. Lệnh migration override qua DB_STATEMENT_TIMEOUT_MS.
const statementTimeoutMs = parsePositiveInt(
  process.env.DB_STATEMENT_TIMEOUT_MS,
  30_000
);

if (!isProduction) {
  if (process.env.DATABASE_URL) {
    const maskedUrl = process.env.DATABASE_URL.replace(/:([^:@]+)@/, ":****@");
    console.log("DATABASE_URL (masked):", maskedUrl);
  }
  console.log("DB_HOST:", config.database.host);
  console.log("DB_PORT:", config.database.port);
  console.log("DB_USERNAME:", config.database.username);
  console.log("DB_DATABASE:", config.database.database);
}

/**
 * TLS tới PostgreSQL, chọn bằng DB_SSL:
 *  - "false"      : không TLS (Postgres trong cùng mạng Docker nội bộ).
 *  - "verify"     : TLS + xác thực chứng chỉ (khuyên dùng). Đặt DB_SSL_CA = PEM
 *                   (hoặc base64 của PEM) nếu CA không nằm trong store hệ thống,
 *                   vd Supabase: tải CA từ dashboard.
 *  - "no-verify"  : TLS nhưng KHÔNG xác thực chứng chỉ (dễ bị MITM). Mặc định khi
 *                   không đặt, để không làm hỏng deployment hiện tại.
 */
function buildSslOptions():
  | boolean
  | { rejectUnauthorized: boolean; ca?: string } {
  const mode = (process.env.DB_SSL || "no-verify").toLowerCase();
  if (mode === "false") return false;
  if (mode === "verify") {
    const raw = process.env.DB_SSL_CA;
    const ca = raw
      ? raw.includes("BEGIN CERTIFICATE")
        ? raw.replace(/\\n/g, "\n")
        : Buffer.from(raw, "base64").toString("utf8")
      : undefined;
    return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
  }
  if (isProduction) {
    console.warn(
      "[db] TLS không xác thực chứng chỉ (DB_SSL=no-verify). Đặt DB_SSL=verify + DB_SSL_CA khi có thể."
    );
  }
  return { rejectUnauthorized: false };
}

const baseConfig: Partial<DataSourceOptions> = {
  type: "postgres",
  synchronize: false,
  logging: !isProduction,
  migrationsTableName: "migrations",
  // "each": mỗi migration một transaction riêng. Bắt buộc để migration có thể đặt
  // `transaction = false` (CREATE INDEX CONCURRENTLY không chạy được trong transaction);
  // chế độ mặc định "all" cấm ghi đè đó.
  migrationsTransactionMode: "each",
  subscribers: [],
};

const developmentConfig: DataSourceOptions = {
  ...baseConfig,
  host: config.database.host,
  port: config.database.port,
  username: config.database.username,
  password: config.database.password,
  database: config.database.database,
  ssl: false,
  entities: [
    User,
    Job,
    Application,
    SavedJob,
    Analytics,
    Company,
    Notification,
    PasswordResetToken,
    Message,
    Conversation,
    BlogCategory,
    BlogPost,
    BlogPostView,
    BlogTag,
    Group,
    GroupMember,
    GroupMessage,
    GroupMessageSeen,
    OutboxEvent,
  ],
  migrations: ["src/migrations/**/*.ts"],
} as DataSourceOptions;

const productionConfig: DataSourceOptions = {
  ...baseConfig,
  ...(process.env.DATABASE_URL
    ? {
        url: process.env.DATABASE_URL,
      }
    : {
        host: config.database.host,
        port: config.database.port,
        username: config.database.username,
        password: config.database.password,
        database: config.database.database,
      }),
  ssl: buildSslOptions(),
  extra: {
    // Fail nhanh khi pool/DB nghẽn thay vì treo request 30s.
    connectionTimeoutMillis: parsePositiveInt(
      process.env.DB_CONNECT_TIMEOUT_MS,
      5_000
    ),
    query_timeout: statementTimeoutMs,
    statement_timeout: statementTimeoutMs,
    // Transaction bỏ quên (vd quên commit/await treo) giữ connection + lock.
    idle_in_transaction_session_timeout: parsePositiveInt(
      process.env.DB_IDLE_TX_TIMEOUT_MS,
      15_000
    ),
    max: parsePositiveInt(process.env.DB_POOL_MAX, 10),
    idleTimeoutMillis: 30000,
  },
  entities: ["dist/entities/**/*.entity.js"],
  migrations: ["dist/migrations/**/*.js"],
} as DataSourceOptions;

console.log("Using config:", isProduction ? "PRODUCTION" : "DEVELOPMENT");

export const AppDataSource = new DataSource(
  isProduction ? productionConfig : developmentConfig
);

export const isDatabaseConnected = (): boolean => {
  return AppDataSource.isInitialized;
};
