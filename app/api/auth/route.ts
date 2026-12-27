import { env } from "cloudflare:workers";
import {
  createSession,
  db,
  destroySession,
  getActor,
  isStaffRole,
  permissionsForRole,
  reply,
  verifyPassword,
  verifyPasswordWhenUserMissing,
} from "@/lib/server-inspire";

export const dynamic = "force-dynamic";

type AuthPostBody = {
  action?: string;
  email?: unknown;
  password?: unknown;
};

type UserAuthRow = {
  id: string;
  email: string;
  name: string;
  role: string;
  password_hash: string;
  active: number;
};

export async function GET(req: Request) {
  try {
    const actor = await getActor(req);
    let hasUsers = false;
    if (env.DB) {
      try {
        const countRow = await env.DB.prepare(
          "SELECT COUNT(*) AS cnt FROM users WHERE active = 1",
        ).first<{ cnt: number }>();
        hasUsers = Number(countRow?.cnt ?? 0) > 0;
      } catch {
        hasUsers = false;
      }
    }
    return reply({ authenticated: !!actor, actor, hasUsers });
  } catch {
    return reply({ error: "Không kiểm tra được phiên đăng nhập." }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as AuthPostBody;
    if (b.action === "logout") {
      const clearCookie = await destroySession(env.DB, req);
      return Response.json(
        { ok: true },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "Set-Cookie": clearCookie,
          },
        },
      );
    }

    if (b.action === "login") {
      const email =
        typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      const password = typeof b.password === "string" ? b.password : "";

      if (!email || !password || email.length > 120) {
        await verifyPasswordWhenUserMissing(password);
        return reply({ error: "Tên đăng nhập hoặc mật khẩu không đúng." }, 401);
      }

      const user = await db()
        .prepare(
          "SELECT id, email, name, role, password_hash, active FROM users WHERE email = ?",
        )
        .bind(email)
        .first<UserAuthRow>();

      if (!user || Number(user.active) !== 1 || !isStaffRole(user.role)) {
        await verifyPasswordWhenUserMissing(password);
        return reply({ error: "Tên đăng nhập hoặc mật khẩu không đúng." }, 401);
      }

      const matched = await verifyPassword(password, user.password_hash);
      if (!matched) {
        return reply({ error: "Tên đăng nhập hoặc mật khẩu không đúng." }, 401);
      }

      const session = await createSession(db(), user.id, req);
      return Response.json(
        {
          ok: true,
          actor: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            source: "session",
            permissions: permissionsForRole(user.role),
          },
          expiresAt: session.expiresAt,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "Set-Cookie": session.cookie,
          },
        },
      );
    }

    return reply({ error: "Thao tác xác thực không hợp lệ." }, 400);
  } catch {
    return reply({ error: "Không xử lý được yêu cầu đăng nhập." }, 500);
  }
}
