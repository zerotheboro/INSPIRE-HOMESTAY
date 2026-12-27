import { db, reply, requirePermission, settings } from "@/lib/server-inspire";
import { vietnamNow } from "@/lib/inspire";
import {
  buildOwnerReport,
  parseReportDateRange,
  type ReportBookingInput,
} from "@/lib/domain/reports";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission(req, "reports:view", {
      unauthenticated: "Vui lòng đăng nhập tài khoản Chủ homestay.",
      forbidden:
        "Chỉ tài khoản Chủ homestay mới có quyền xem báo cáo doanh thu và công suất.",
    });
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const todayVn = vietnamNow().slice(0, 10);
    const parsedRange = parseReportDateRange(
      url.searchParams.get("from"),
      url.searchParams.get("to"),
      todayVn,
    );
    if (!parsedRange.ok) {
      return reply({ error: parsedRange.error }, 400);
    }

    const { from, to, days } = parsedRange;
    const windowStart = `${from}T00:00`;
    const windowEnd = new Date(
      Date.parse(windowStart + "Z") + days * 86_400_000,
    )
      .toISOString()
      .slice(0, 16);

    const [cfg, rows] = await Promise.all([
      settings(),
      db()
        .prepare(
          "SELECT id, room, start, end, status, data FROM bookings WHERE (start >= ? AND start < ?) OR (room IS NOT NULL AND status = 'confirmed' AND start < ? AND end > ?)",
        )
        .bind(windowStart, windowEnd, windowEnd, windowStart)
        .all<{
          id: string;
          room: number | null;
          start: string;
          end: string;
          status: string;
          data: string;
        }>(),
    ]);

    const parsedBookings: ReportBookingInput[] = rows.results.map((r) => ({
      id: r.id,
      room: r.room == null ? null : Number(r.room),
      start: r.start,
      end: r.end,
      status: r.status,
      data: JSON.parse(String(r.data)) as Record<string, unknown>,
    }));

    const report = buildOwnerReport(
      parsedBookings,
      cfg.rooms,
      { from, to, days },
      new Date().toISOString(),
    );

    return reply({ report });
  } catch {
    return reply({ error: "Không tải được báo cáo doanh thu và công suất." }, 503);
  }
}
