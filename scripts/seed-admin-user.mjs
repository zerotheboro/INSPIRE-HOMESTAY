import { execFileSync } from "node:child_process";

const PBKDF2_ITERATIONS = 100_000;
const ROLES = new Set(["owner", "receptionist", "staff"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
      out[key] = val;
    }
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

const args = parseArgs(process.argv.slice(2));
const isRemote = args.remote === "true";
const configPath = String(
  args.config || (isRemote ? "wrangler.production.jsonc" : "dist/server/wrangler.json"),
);
const email = String(args.email || process.env.ADMIN_SEED_EMAIL || "")
  .trim()
  .toLowerCase();
const name = String(args.name || process.env.ADMIN_SEED_NAME || "Chủ Inspire").trim();
const role = String(args.role || process.env.ADMIN_SEED_ROLE || "owner")
  .trim()
  .toLowerCase();
const password = String(process.env.ADMIN_SEED_PASSWORD || "");

if (!email || !/^[a-z0-9._@-]{3,120}$/.test(email)) {
  console.error(
    "Thiếu hoặc sai định dạng --email/--username (3–120 ký tự: chữ thường, số, ., _, -, @).",
  );
  process.exit(1);
}
if (!ROLES.has(role)) {
  console.error("Vai trò --role phải là owner, receptionist hoặc staff.");
  process.exit(1);
}
if (!name || name.length > 80) {
  console.error("Họ tên --name không hợp lệ (1–80 ký tự).");
  process.exit(1);
}
if (password.length < 8 || password.length > 128 || !password.trim()) {
  console.error(
    "Vui lòng đặt biến môi trường ADMIN_SEED_PASSWORD (tối thiểu 8 ký tự, không truyền mật khẩu trực tiếp trên dòng lệnh).",
  );
  process.exit(1);
}

const passwordHash = await hashPassword(password);
const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
const now = new Date().toISOString();

const sql = [
  `INSERT INTO users (id, email, name, role, password_hash, active, created_at)`,
  `VALUES (${sqlLiteral(id)}, ${sqlLiteral(email)}, ${sqlLiteral(name)}, ${sqlLiteral(role)}, ${sqlLiteral(passwordHash)}, 1, ${sqlLiteral(now)})`,
  `ON CONFLICT(email) DO UPDATE SET name=excluded.name, role=excluded.role, password_hash=excluded.password_hash, active=1;`,
].join(" ");

const wranglerArgs = [
  "--import",
  "./scripts/sites-env.mjs",
  "./node_modules/wrangler/bin/wrangler.js",
  "d1",
  "execute",
  "DB",
  ...(isRemote ? ["--remote"] : ["--local", "--persist-to", ".wrangler/state"]),
  "--config",
  configPath,
  "--command",
  sql,
];

execFileSync(process.execPath, wranglerArgs, { stdio: "inherit" });

console.log(
  `Đã khởi tạo/cập nhật tài khoản (${isRemote ? "REMOTE D1" : "LOCAL D1"}): ${email} (role=${role}).`,
);
