import { env } from "cloudflare:workers";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_HOURS,
  type StaffRole,
} from "../policies";
import { randomHex, sha256Hex } from "./password";
import {
  can,
  isStaffRole,
  permissionsForRole,
  type Permission,
} from "./roles";

export type AuthSource = "session" | "chatgpt_sites" | "dev_mock";

export type AuthActor = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  source: AuthSource;
  permissions: Permission[];
};

const SITES_OWNER_EMAIL_SHA256 =
  "4425ee614a8fb583e5eb684d5722cb0444d945553aa02327ee503763b85ba5bb";

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

function cookieAttributes(req: Request, maxAgeSeconds: number): string {
  let secure = "";
  try {
    if (new URL(req.url).protocol === "https:") {
      secure = "; Secure";
    }
  } catch {
    // Fallback without Secure flag only on malformed non-HTTPS URLs.
  }
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearSessionCookie(req: Request): string {
  return `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`;
}

export async function createSession(
  database: D1Database,
  userId: string,
  req: Request,
): Promise<{ cookie: string; expiresAt: string }> {
  const token = randomHex(32);
  const idHash = await sha256Hex(token);
  const now = new Date();
  const maxAge = SESSION_TTL_HOURS * 3600;
  const expiresAt = new Date(now.getTime() + maxAge * 1000).toISOString();
  const nowIso = now.toISOString();

  await database.batch([
    database.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(nowIso),
    database
      .prepare(
        "INSERT INTO sessions (id_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(idHash, userId, expiresAt, nowIso),
  ]);

  return {
    cookie: `${SESSION_COOKIE_NAME}=${token}; ${cookieAttributes(req, maxAge)}`,
    expiresAt,
  };
}

export async function destroySession(
  database: D1Database | undefined,
  req: Request,
): Promise<string> {
  const token = parseCookie(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (database && token && /^[0-9a-f]{64}$/.test(token)) {
    try {
      const idHash = await sha256Hex(token);
      await database.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(idHash).run();
    } catch {
      // Ignore if sessions table is not yet migrated.
    }
  }
  return clearSessionCookie(req);
}

export async function revokeUserSessions(
  database: D1Database,
  userId: string,
): Promise<void> {
  await database.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
}

export async function getActor(req: Request): Promise<AuthActor | null> {
  // 1. Standalone Cloudflare Workers D1 session cookie takes priority
  const token = parseCookie(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (env.DB && token && /^[0-9a-f]{64}$/.test(token)) {
    try {
      const idHash = await sha256Hex(token);
      const row = await env.DB.prepare(
        "SELECT u.id, u.email, u.name, u.role, u.active, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?",
      )
        .bind(idHash)
        .first<{
          id: string;
          email: string;
          name: string;
          role: string;
          active: number;
          expires_at: string;
        }>();
      if (
        row &&
        Number(row.active) === 1 &&
        isStaffRole(row.role) &&
        row.expires_at > new Date().toISOString()
      ) {
        return {
          id: row.id,
          email: row.email,
          name: row.name,
          role: row.role,
          source: "session",
          permissions: permissionsForRole(row.role),
        };
      }
    } catch {
      // Fall through safely if D1 auth tables are not yet initialized.
    }
  }

  // 2. Platform identity headers fallback:
  //    - Dev local QA mockAuth (stripped from production bundle via import.meta.env.DEV)
  //    - ChatGPT Sites owner header ONLY when explicitly enabled via TRUST_CHATGPT_SITES_AUTH="true"
  //      (disabled by default on standalone Cloudflare Workers to prevent header spoofing).
  const uid = req.headers.get("oai-authenticated-user-id");
  const email = req.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  if (!uid || !email) return null;

  if (import.meta.env.DEV) {
    const devUid = env.LOCAL_DEV_ADMIN_UID?.trim();
    const devEmail = env.LOCAL_DEV_ADMIN_EMAIL?.trim().toLowerCase();
    if (devUid && devEmail && uid === devUid && email === devEmail) {
      return {
        id: `dev:${uid}`,
        email,
        name: "Quản trị QA Local",
        role: "owner",
        source: "dev_mock",
        permissions: permissionsForRole("owner"),
      };
    }
  }

  if (env.TRUST_CHATGPT_SITES_AUTH === "true") {
    const hash = await sha256Hex(email);
    if (hash === SITES_OWNER_EMAIL_SHA256) {
      return {
        id: `sites:${uid}`,
        email,
        name: "Chủ homestay",
        role: "owner",
        source: "chatgpt_sites",
        permissions: permissionsForRole("owner"),
      };
    }
  }

  return null;
}

export async function requirePermission(
  req: Request,
  permission: Permission,
  messages?: { unauthenticated?: string; forbidden?: string },
): Promise<{ ok: true; actor: AuthActor } | { ok: false; response: Response }> {
  const actor = await getActor(req);
  if (!actor) {
    return {
      ok: false,
      response: Response.json(
        {
          claimable: false,
          authenticated: false,
          error:
            messages?.unauthenticated ??
            "Vui lòng đăng nhập tài khoản quản trị.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  if (!can(actor.role, permission)) {
    return {
      ok: false,
      response: Response.json(
        {
          authenticated: true,
          role: actor.role,
          error:
            messages?.forbidden ??
            "Tài khoản của bạn không có quyền thực hiện thao tác này.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  return { ok: true, actor };
}
