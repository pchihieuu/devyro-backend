/**
 * Seed dữ liệu GIẢ cho load test / đo hiệu năng.
 *
 *   npm run seed:load                      # quy mô mặc định (xem SCALE bên dưới)
 *   npm run seed:load -- --reset           # xoá dữ liệu cũ rồi seed lại
 *   npm run seed:load -- --scale=0.1       # nhỏ (10%) để thử nhanh
 *   npm run seed:load -- --scale=2         # lớn gấp đôi
 *
 * AN TOÀN: chỉ chạy trên database có tên kết thúc bằng `_test` hoặc `_loadtest`
 * (`--reset` TRUNCATE nhiều bảng). Kết nối đọc từ DB_HOST/DB_PORT/DB_USERNAME/
 * DB_PASSWORD/DB_DATABASE, phải khai báo tường minh.
 *
 * Tài khoản sinh ra (mật khẩu chung: LoadTest@123):
 *   employer : loadtest-employer-{1..E}@loadtest.dev   (mỗi người 1 công ty)
 *   jobseeker: loadtest-seeker-{1..S}@loadtest.dev     (đã có `resume`, ứng tuyển được ngay)
 *   admin    : loadtest-admin@loadtest.dev
 *
 * Dùng generate_series trong Postgres nên seed hàng trăm nghìn dòng chỉ vài giây.
 * Phân bố có chủ đích: job "nóng" nhận nhiều đơn hơn (power-law), job rải 180 ngày,
 * ~15% job đã đóng, mô tả/yêu cầu dài thật để row width giống production.
 */
import { Client } from "pg";
import * as bcrypt from "bcryptjs";

const SAFE_DB = /_(test|loadtest)$/;
const PASSWORD = "LoadTest@123";

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const scale = Number(arg("scale") ?? "1");
if (!Number.isFinite(scale) || scale <= 0) {
  console.error("--scale phải là số dương");
  process.exit(2);
}
const n = (base: number) => Math.max(1, Math.round(base * scale));

const SCALE = {
  employers: n(1_500), // = số công ty
  seekers: n(18_500),
  jobs: n(60_000),
  applications: n(250_000),
  savedJobs: n(60_000),
  notifications: n(300_000),
  blogPosts: n(1_500),
  blogTags: 30,
};

const required = [
  "DB_HOST",
  "DB_PORT",
  "DB_USERNAME",
  "DB_PASSWORD",
  "DB_DATABASE",
];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Thiếu biến môi trường: ${missing.join(", ")}`);
  process.exit(2);
}
if (!SAFE_DB.test(process.env.DB_DATABASE as string)) {
  console.error(
    `Từ chối: DB_DATABASE="${process.env.DB_DATABASE}" không kết thúc bằng _test/_loadtest.`
  );
  process.exit(2);
}

const pgArr = (items: string[]) =>
  `ARRAY[${items.map((s) => `'${s.replace(/'/g, "''")}'`).join(",")}]`;

const LOCATIONS = pgArr([
  "Ho Chi Minh City",
  "Ha Noi",
  "Da Nang",
  "Can Tho",
  "Hai Phong",
  "Remote",
  "Binh Duong",
  "Hue",
]);
const SKILLS = pgArr([
  "javascript",
  "typescript",
  "react",
  "node.js",
  "express",
  "postgresql",
  "redis",
  "docker",
  "aws",
  "java",
  "spring",
  "python",
  "django",
  "go",
  "kubernetes",
  "rabbitmq",
  "graphql",
  "vue",
  "angular",
  "sql",
  "mongodb",
  "git",
  "ci/cd",
  "linux",
  "figma",
  "php",
  "laravel",
  "c#",
  ".net",
  "flutter",
]);
const ROLES = pgArr([
  "Backend Developer",
  "Frontend Developer",
  "Full-stack Developer",
  "DevOps Engineer",
  "Data Engineer",
  "QA Engineer",
  "Mobile Developer",
  "Product Designer",
  "Engineering Manager",
  "Machine Learning Engineer",
  "Security Engineer",
  "Business Analyst",
]);
const TECH = pgArr([
  "React",
  "Node.js",
  "Java",
  "Python",
  "Go",
  ".NET",
  "PHP",
  "Flutter",
  "AWS",
  "Kubernetes",
]);
const CATEGORIES = pgArr([
  "Software Development",
  "Data & AI",
  "DevOps & Cloud",
  "QA & Testing",
  "Design",
  "Product & Management",
  "Security",
  "Mobile",
]);
const INDUSTRIES = pgArr([
  "Software",
  "Fintech",
  "E-commerce",
  "Gaming",
  "Outsourcing",
  "Telecom",
  "Education",
  "Healthcare",
]);
const SIZES = pgArr(["1-10", "11-50", "51-200", "201-500", "500+"]);

// Chọn 1 phần tử ngẫu nhiên (1-based) từ mảng pool.
const pick = (pool: string, seed: string) =>
  `(${pool})[1 + floor(random() * array_length(${pool}, 1))::int + 0 * (${seed})]`;

const PARAGRAPH =
  "We are building scalable products used by thousands of customers every day. " +
  "You will design, implement and operate services, collaborate with product and design, " +
  "review code, write tests and improve performance and reliability. ";
const REQUIREMENT =
  "3+ years of professional experience. Strong fundamentals in data structures, APIs and databases. " +
  "Comfortable with Git, CI/CD and cloud platforms. Good communication skills in English. ";

async function main() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });
  await client.connect();
  const q = async (label: string, sql: string, params: unknown[] = []) => {
    const t0 = Date.now();
    const res = await client.query(sql, params);
    console.log(
      `  ✓ ${label.padEnd(34)} ${String(res.rowCount ?? 0).padStart(
        8
      )} dòng  (${Date.now() - t0}ms)`
    );
  };

  const [{ db }] = (await client.query("SELECT current_database() AS db")).rows;
  if (!SAFE_DB.test(db))
    throw new Error(`Database thực tế "${db}" không an toàn`);
  console.log(`Seed vào ${db} — scale=${scale}`, SCALE);

  const existing = (
    await client.query(
      `SELECT count(*)::int AS c FROM users WHERE email LIKE '%@loadtest.dev'`
    )
  ).rows[0].c;
  if (existing > 0 && !flag("reset")) {
    console.error(
      `Đã có ${existing} user loadtest. Dùng --reset để xoá và seed lại.`
    );
    process.exit(1);
  }
  if (flag("reset")) {
    await q(
      "TRUNCATE (reset)",
      `TRUNCATE users, companies, jobs, applications, saved_jobs, notifications,
                blog_post_tags, blog_posts, blog_tags, blog_categories RESTART IDENTITY CASCADE`
    );
  }

  await client.query("SELECT setseed(0.42)"); // kết quả ngẫu nhiên nhưng lặp lại được
  await client.query("SET synchronous_commit = off"); // seed nhanh hơn, an toàn vì là DB test
  const hash = await bcrypt.hash(PASSWORD, 10); // cùng cost với PasswordUtils

  console.log("Users & companies");
  await q(
    "admin",
    `INSERT INTO users (name,email,password,role,username) VALUES ('Load Admin','loadtest-admin@loadtest.dev',$1,'admin','lt_admin')`,
    [hash]
  );
  await q(
    "employers",
    `INSERT INTO users (name,email,password,role,username,title,location,"createdAt")
     SELECT 'Employer '||g, 'loadtest-employer-'||g||'@loadtest.dev', $1, 'employer', 'lt_emp_'||g,
            'Hiring Manager', ${pick(
              LOCATIONS,
              "g"
            )}, now() - random()*interval '400 days'
     FROM generate_series(1,${SCALE.employers}) g`,
    [hash]
  );
  await q(
    "jobseekers",
    `INSERT INTO users (name,email,password,role,username,title,location,skills,resume,bio,"workPreference","createdAt")
     SELECT 'Seeker '||g, 'loadtest-seeker-'||g||'@loadtest.dev', $1, 'jobseeker', 'lt_seeker_'||g,
            ${pick(ROLES, "g")}, ${pick(LOCATIONS, "g")},
            ARRAY[${pick(SKILLS, "g")}, ${pick(SKILLS, "g")}, ${pick(
      SKILLS,
      "g"
    )}, ${pick(SKILLS, "g")}],
            'https://res.cloudinary.example/loadtest/resume-'||g||'.pdf',
            '${PARAGRAPH.replace(/'/g, "''")}',
            (ARRAY['remote','onsite','hybrid'])[1 + (g % 3)]::users_workpreference_enum,
            now() - random()*interval '400 days'
     FROM generate_series(1,${SCALE.seekers}) g`,
    [hash]
  );
  await q(
    "companies",
    `INSERT INTO companies (name,description,industry,size,address,website,"foundedYear","employerId","createdAt")
     SELECT 'LoadTest Tech '||u.rn, '${PARAGRAPH.repeat(2).replace(
       /'/g,
       "''"
     )}',
            ${pick(INDUSTRIES, "u.rn")}, ${pick(SIZES, "u.rn")}, ${pick(
      LOCATIONS,
      "u.rn"
    )},
            'https://company'||u.rn||'.example.com', (1995 + (u.rn % 28))::text, u.id, u."createdAt"
     FROM (SELECT id, "createdAt", row_number() OVER (ORDER BY email) rn FROM users WHERE role='employer' AND email LIKE 'loadtest-employer-%') u`
  );

  // Bảng tạm đánh số 1..N để join nhanh theo chỉ số
  await client.query(
    `CREATE TEMP TABLE _lt_company AS SELECT row_number() OVER (ORDER BY id)::int rn, id FROM companies`
  );
  await client.query(`CREATE UNIQUE INDEX ON _lt_company(rn)`);
  await client.query(
    `CREATE TEMP TABLE _lt_seeker AS SELECT row_number() OVER (ORDER BY id)::int rn, id FROM users WHERE role='jobseeker'`
  );
  await client.query(`CREATE UNIQUE INDEX ON _lt_seeker(rn)`);

  console.log("Jobs");
  await q(
    "jobs",
    `INSERT INTO jobs (title,description,requirement,location,category,type,"salaryMin","salaryMax","isClosed","createdAt","updatedAt","companyId",level,skills)
     SELECT ${pick(TECH, "g")}||' '||${pick(ROLES, "g")},
            repeat('${PARAGRAPH.replace(
              /'/g,
              "''"
            )}', 6), repeat('${REQUIREMENT.replace(/'/g, "''")}', 4),
            ${pick(LOCATIONS, "g")}, ${pick(CATEGORIES, "g")},
            (ARRAY['Full-time','Part-time','Contract','Internship','Freelance','Remote','Hybrid'])[1 + (g % 7)]::jobs_type_enum,
            sal.mn, sal.mn + 500 + floor(random()*2500)::int,
            random() < 0.15,
            ts, ts,
            c.id,
            (ARRAY['Intern','Fresher','Junior','Middle','Senior','Lead'])[1 + (g % 6)]::jobs_level_enum,
            ARRAY[${pick(SKILLS, "g")}, ${pick(SKILLS, "g")}, ${pick(
      SKILLS,
      "g"
    )}]
     FROM generate_series(1,${SCALE.jobs}) g
     CROSS JOIN LATERAL (SELECT 500 + floor(random()*2500)::int AS mn, now() - random()*interval '180 days' AS ts) sal
     JOIN _lt_company c ON c.rn = 1 + (g % ${SCALE.employers})`
  );
  await client.query(
    `CREATE TEMP TABLE _lt_job AS SELECT row_number() OVER (ORDER BY id)::int rn, id, "createdAt" FROM jobs`
  );
  await client.query(`CREATE UNIQUE INDEX ON _lt_job(rn)`);
  const jobCount = (await client.query("SELECT count(*)::int c FROM _lt_job"))
    .rows[0].c;

  console.log("Applications / saved jobs / notifications");
  await q(
    "applications",
    `INSERT INTO applications (resume,status,"createdAt","updatedAt","jobId","applicantId")
     SELECT DISTINCT ON (j.id, s.id)
            'https://res.cloudinary.example/loadtest/resume-'||x.sr||'.pdf',
            (CASE WHEN x.r < 0.45 THEN 'Applied' WHEN x.r < 0.65 THEN 'In Review' WHEN x.r < 0.75 THEN 'Interview'
                  WHEN x.r < 0.83 THEN 'Accepted' WHEN x.r < 0.98 THEN 'Rejected' ELSE 'Withdrawn' END)::applications_status_enum,
            j."createdAt" + random() * (now() - j."createdAt"),
            now(), j.id, s.id
     FROM (SELECT 1 + floor(${jobCount} * power(random(), 2))::int AS jr,        -- job "nóng" nhận nhiều đơn
                  1 + floor(${SCALE.seekers} * random())::int AS sr, random() AS r
           FROM generate_series(1,${SCALE.applications})) x
     JOIN _lt_job j ON j.rn = x.jr JOIN _lt_seeker s ON s.rn = x.sr`
  );
  await q(
    "saved_jobs",
    `INSERT INTO saved_jobs ("jobseekerId","jobId")
     SELECT DISTINCT s.id, j.id
     FROM (SELECT 1 + floor(${SCALE.seekers} * random())::int sr, 1 + floor(${jobCount} * power(random(),2))::int jr
           FROM generate_series(1,${SCALE.savedJobs})) x
     JOIN _lt_seeker s ON s.rn = x.sr JOIN _lt_job j ON j.rn = x.jr`
  );
  await q(
    "notifications",
    `INSERT INTO notifications (title,message,type,"isRead","userId","createdAt","updatedAt")
     SELECT 'Notification '||g, 'Your application status was updated. ${PARAGRAPH.slice(
       0,
       60
     )}',
            (ARRAY['application_status_updated','job_applied','job_saved'])[1 + (g % 3)]::notifications_type_enum,
            random() < 0.6, s.id, ts, ts
     FROM generate_series(1,${SCALE.notifications}) g
     CROSS JOIN LATERAL (SELECT now() - random()*interval '120 days' AS ts) t
     JOIN _lt_seeker s ON s.rn = 1 + floor(random() * ${SCALE.seekers})::int`
  );

  console.log("Blog");
  await q(
    "blog_categories",
    `INSERT INTO blog_categories (name,slug,type,"isActive")
     SELECT 'Category '||g, 'category-'||g, (CASE WHEN g <= 3 THEN 'portal_news' ELSE 'industry_news' END)::blog_categories_type_enum, true FROM generate_series(1,6) g`
  );
  await q(
    "blog_tags",
    `INSERT INTO blog_tags (name,slug) SELECT 'Tag '||g, 'tag-'||g FROM generate_series(1,${SCALE.blogTags}) g`
  );
  await q(
    "blog_posts",
    `INSERT INTO blog_posts (title,slug,excerpt,content,status,"viewCount","publishedAt","authorId","categoryId","createdAt","updatedAt")
     SELECT ${pick(
       TECH,
       "g"
     )}||' tips and news #'||g, 'post-'||g, 'Short summary of post '||g||'. ${PARAGRAPH.slice(
      0,
      80
    )}',
            repeat('${PARAGRAPH.replace(/'/g, "''")}', 12),
            (CASE WHEN random() < 0.9 THEN 'published' WHEN random() < 0.8 THEN 'draft' ELSE 'archived' END)::blog_posts_status_enum,
            floor(random()*5000)::int, ts, (SELECT id FROM users WHERE email='loadtest-admin@loadtest.dev'),
            (SELECT id FROM blog_categories ORDER BY slug OFFSET (g % 6) LIMIT 1), ts, ts
     FROM generate_series(1,${
       SCALE.blogPosts
     }) g CROSS JOIN LATERAL (SELECT now() - random()*interval '365 days' AS ts) t`
  );
  await q(
    "blog_post_tags",
    `INSERT INTO blog_post_tags ("postId","tagId")
     SELECT DISTINCT p.id, t.id
     FROM (SELECT id, row_number() OVER (ORDER BY slug) rn FROM blog_posts) p
     CROSS JOIN generate_series(1,3) k
     JOIN (SELECT id, row_number() OVER (ORDER BY slug) rn FROM blog_tags) t ON t.rn = 1 + ((p.rn * k) % ${SCALE.blogTags})`
  );

  await q(
    "companies.totalJobs/activeJobs",
    `UPDATE companies c SET "totalJobs"=x.total, "activeJobs"=x.active
     FROM (SELECT "companyId", count(*)::int total, count(*) FILTER (WHERE NOT "isClosed")::int active FROM jobs GROUP BY 1) x
     WHERE c.id = x."companyId"`
  );

  console.log("ANALYZE…");
  await client.query("ANALYZE");

  const sizes = await client.query(`
    SELECT relname AS t, n_live_tup::bigint AS rows, pg_size_pretty(pg_total_relation_size(relid)) AS size
    FROM pg_stat_user_tables WHERE relname IN ('users','companies','jobs','applications','saved_jobs','notifications','blog_posts')
    ORDER BY pg_total_relation_size(relid) DESC`);
  console.table(sizes.rows);
  console.log(
    `Xong. Đăng nhập thử: loadtest-seeker-1@loadtest.dev / ${PASSWORD}`
  );
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
