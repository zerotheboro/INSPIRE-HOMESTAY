import { env } from "cloudflare:workers";
import {
  activeBookingSql,
  addMinutesLocalIso,
  bookingOverlapSql,
  buildCreditCode,
  calculateBookingTotals,
  can,
  completedBookingSql,
  computeCreditExpiryIso,
  db,
  evaluateCreditRedemption,
  getActor,
  getBlocks,
  hashPassword,
  isBookingChannel,
  isCompletedRoomBooking,
  isRoomCleanStatus,
  isStaffRole,
  isStayStatus,
  noBlockOverlapSql,
  reply,
  requirePermission,
  revokeUserSessions,
  settings,
  sha256Hex,
  validateExtraHours,
  validatePasswordInput,
  type Permission,
} from "@/lib/server-inspire";
import {
  amenities,
  breakfastItems,
  canBookPlan,
  defaultBedSize,
  defaults,
  defaultServices,
  initialBlocks,
  maxRoomPhotos,
  period,
  plans,
  roomPhotos,
  vietnamNow,
  type Block,
} from "@/lib/inspire";
import {
  CANCEL_CREDIT_DAYS,
  MAX_EXTRA_HOURS,
  TURNOVER_BUFFER_MINUTES,
  type BookingChannel,
  type StaffRole,
} from "@/lib/policies";

type AdminPostBody = {
  action?: string;
  room?: unknown;
  roomId?: unknown;
  cleanStatus?: unknown;
  services?: unknown;
  blocks?: unknown;
  id?: string;
  status?: string;
  userId?: unknown;
  email?: unknown;
  name?: unknown;
  role?: unknown;
  password?: unknown;
  active?: unknown;
  // Task 012-D operational fields
  channel?: unknown;
  date?: unknown;
  time?: unknown;
  plan?: unknown;
  phone?: unknown;
  guests?: unknown;
  note?: unknown;
  breakfast?: Record<string, unknown>;
  bbqRequested?: unknown;
  extraHours?: unknown;
  extendCheckout?: unknown;
  surchargeNote?: unknown;
  initialStatus?: unknown;
  redeemCreditId?: unknown;
  creditNote?: unknown;
  stayStatus?: unknown;
};

type DbUserRow = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  active: number;
  created_at: string;
};

const ACTION_PERMISSIONS: Record<string, Permission> = {
  claim: "rooms:manage",
  room: "rooms:manage",
  services: "services:manage",
  blocks: "blocks:manage",
  deleteDocs: "docs:delete",
  status: "orders:update_status",
  surcharge: "orders:update_status",
  cancelWithCredit: "orders:update_status",
  stayStatus: "orders:update_status",
  createManualBooking: "orders:create_manual",
  cleanRoom: "rooms:clean",
  createUser: "users:manage",
  updateUser: "users:manage",
};

const CONFLICT_MSG =
  TURNOVER_BUFFER_MINUTES > 0
    ? `Không thể cập nhật đơn vì phòng đang được khách khác giữ, đã có booking (kể cả ${TURNOVER_BUFFER_MINUTES} phút dọn phòng) hoặc đang bị khóa trong khung giờ này.`
    : "Không thể cập nhật đơn vì phòng đang được khách khác giữ, đã có booking hoặc đang bị khóa trong khung giờ này.";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission(req, "schedule:view", {
      unauthenticated: "Vui lòng đăng nhập tài khoản quản trị.",
    });
    if (!auth.ok) return auth.response;

    const { actor } = auth;
    const s = await settings();
    const rawBlocks = await getBlocks();
    const nowIso = new Date().toISOString();
    const canViewPii = can(actor.role, "orders:view_pii");

    const bookings = canViewPii
      ? (
          await db()
            .prepare(
              "SELECT * FROM bookings WHERE status<>'holding' OR json_extract(data,'$.holdExpires') > ? ORDER BY created DESC LIMIT 500",
            )
            .bind(nowIso)
            .all()
        ).results.map((b) => {
          const parsed = JSON.parse(String(b.data)) as Record<string, unknown>;
          const documents = parsed.documents;
          const data = Object.fromEntries(
            Object.entries(parsed).filter(
              ([k]) =>
                k !== "holdTokenHash" &&
                k !== "completionTokenHash" &&
                k !== "documents",
            ),
          );
          const source: BookingChannel = isBookingChannel(parsed.source)
            ? parsed.source
            : "website";
          return {
            ...b,
            data: {
              ...data,
              source,
              hasDocuments: !!documents,
              isIncompleteHold:
                b.room != null && !isCompletedRoomBooking(Number(b.room), parsed),
            },
          };
        })
      : (
          await db()
            .prepare(
              "SELECT id, room, start, end, status, data, created FROM bookings WHERE room IS NOT NULL AND (status IN ('pending','confirmed') OR (status='holding' AND json_extract(data,'$.holdExpires') > ?)) ORDER BY start ASC LIMIT 300",
            )
            .bind(nowIso)
            .all()
        ).results.map((b) => {
          const parsed = JSON.parse(String(b.data)) as Record<string, unknown>;
          return {
            id: b.id,
            room: b.room,
            start: b.start,
            end: b.end,
            status: b.status,
            created: b.created,
            data: {
              roomName: String(parsed.roomName ?? ""),
              plan: String(parsed.plan ?? ""),
              name: "",
              phone: "",
              guests: Number(parsed.guests) || 0,
              price: null,
              total: null,
              extras: [],
            },
          };
        });

    const blocks = canViewPii
      ? rawBlocks
      : rawBlocks.map((blk) => ({ ...blk, note: "" }));

    let users:
      | Array<{
          id: string;
          email: string;
          name: string;
          role: StaffRole;
          active: boolean;
          createdAt: string;
        }>
      | undefined;

    if (can(actor.role, "users:manage")) {
      try {
        const userRows = await db()
          .prepare(
            "SELECT id, email, name, role, active, created_at FROM users ORDER BY created_at ASC",
          )
          .all<DbUserRow>();
        users = userRows.results.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: isStaffRole(u.role) ? u.role : "staff",
          active: Number(u.active) === 1,
          createdAt: u.created_at,
        }));
      } catch {
        users = [];
      }
    }

    return reply({
      actor,
      ...s,
      blocks,
      bookings,
      ...(users ? { users } : {}),
    });
  } catch {
    return reply({ error: "Không tải được quản lý." }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as AdminPostBody;
    const action = typeof b.action === "string" ? b.action : "";
    const requiredPermission = ACTION_PERMISSIONS[action];

    if (!requiredPermission) {
      const actor = await getActor(req);
      if (!actor) return reply({ error: "Không có quyền quản lý." }, 403);
      return reply({ error: "Thao tác không hợp lệ." }, 400);
    }

    const auth = await requirePermission(req, requiredPermission, {
      unauthenticated: "Không có quyền quản lý.",
      forbidden: "Tài khoản của bạn không có quyền thực hiện thao tác này.",
    });
    if (!auth.ok) return auth.response;
    const { actor } = auth;

    if (action === "claim") return reply({ ok: true });

    if (action === "room") {
      const r =
        b.room && typeof b.room === "object" && !Array.isArray(b.room)
          ? (b.room as Record<string, unknown>)
          : null;
      if (!r) return reply({ error: "Phòng không hợp lệ." }, 400);
      const base = defaults.find((x) => x.id === Number(r.id));
      if (!base) return reply({ error: "Phòng không hợp lệ." }, 400);
      const rawPhotos = Array.isArray(r.photos) ? r.photos : r.photo ? [r.photo] : [];
      const photos = rawPhotos.filter((p): p is string => typeof p === "string");
      if (
        photos.length !== rawPhotos.length ||
        photos.length > maxRoomPhotos + roomPhotos(base).length ||
        photos.some(
          (p) =>
            p.length > 900000 ||
            !(
              /^\/api\/room-photo\?key=room-[1-9]-[0-9a-f-]{36}\.jpg$/.test(p) ||
              /^data:image\/(jpeg|png|webp);base64,/.test(p) ||
              /^https:\/\//.test(p) ||
              roomPhotos(base).includes(p)
            ),
        ) ||
        JSON.stringify(photos).length > 1600000
      ) {
        return reply({ error: "Ảnh không hợp lệ hoặc vượt giới hạn." }, 400);
      }
      if (
        photos.some(
          (p) =>
            p.startsWith("/api/room-photo?key=") &&
            !p.startsWith("/api/room-photo?key=room-" + base.id + "-"),
        )
      ) {
        return reply({ error: "Ảnh không thuộc phòng này." }, 400);
      }
      const existing = (await settings()).rooms.find((x) => x.id === base.id);
      const rawPrices =
        r.prices && typeof r.prices === "object"
          ? (r.prices as Record<string, unknown>)
          : {};
      const prices = Object.fromEntries(
        plans.map((p) => [
          p.id,
          !canBookPlan(base.id, p.id) || rawPrices[p.id] == null || rawPrices[p.id] === ""
            ? null
            : Math.max(0, Math.round(Number(rawPrices[p.id]) || 0)),
        ]),
      );
      const rawAmenities = Array.isArray(r.amenities) ? r.amenities : [];
      const cleanStatus = isRoomCleanStatus(r.cleanStatus)
        ? r.cleanStatus
        : existing?.cleanStatus;
      const room = {
        ...base,
        name: String(r.name || base.name).slice(0, 80),
        description: String(r.description ?? "").slice(0, 500),
        photo: "",
        photos: [...new Set(photos)],
        bedSize: String(r.bedSize || defaultBedSize).trim().slice(0, 40) || defaultBedSize,
        area: 50,
        beds: r.beds == null ? null : Math.max(1, Math.min(20, Number(r.beds) || 1)),
        bathroom: base.bathroom,
        amenities: amenities.filter((a) => rawAmenities.includes(a)),
        prices,
        active: !!r.active,
        ...(cleanStatus ? { cleanStatus } : {}),
        ...(existing?.cleanUpdatedAt ? { cleanUpdatedAt: existing.cleanUpdatedAt } : {}),
      };
      await db()
        .prepare(
          "INSERT INTO rooms(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        )
        .bind(room.id, JSON.stringify(room))
        .run();
    } else if (action === "cleanRoom") {
      const roomId = Number(b.roomId);
      if (!Number.isInteger(roomId) || roomId < 1 || roomId > 9 || !isRoomCleanStatus(b.cleanStatus)) {
        return reply({ error: "Trạng thái dọn phòng không hợp lệ." }, 400);
      }
      const current = (await settings()).rooms.find((x) => x.id === roomId);
      if (!current) return reply({ error: "Không tìm thấy phòng." }, 404);
      const updated = {
        ...current,
        cleanStatus: b.cleanStatus,
        cleanUpdatedAt: new Date().toISOString(),
      };
      await db()
        .prepare(
          "INSERT INTO rooms(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        )
        .bind(roomId, JSON.stringify(updated))
        .run();
    } else if (action === "services") {
      const rawServices = Array.isArray(b.services) ? b.services : [];
      const services = defaultServices.map((s) => {
        const r = rawServices.find(
          (x): x is Record<string, unknown> =>
            !!x && typeof x === "object" && (x as Record<string, unknown>).id === s.id,
        );
        return {
          ...s,
          name: String(r?.name || s.name).slice(0, 80),
          unit: String(r?.unit || s.unit).slice(0, 30),
          price:
            r?.price == null || r.price === ""
              ? null
              : Math.max(0, Math.round(Number(r.price) || 0)),
          active: r?.active !== false,
        };
      });
      await db()
        .prepare(
          "INSERT INTO config(key,value) VALUES('services',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(JSON.stringify(services))
        .run();
    } else if (action === "blocks") {
      if (!Array.isArray(b.blocks) || b.blocks.length > 300) {
        return reply({ error: "Lịch khóa không hợp lệ." }, 400);
      }
      const blocks: Block[] = b.blocks.map((raw) => {
        const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        return {
          id: String(x.id ?? "").slice(0, 80),
          room: Number(x.room),
          start: String(x.start ?? ""),
          end: String(x.end ?? ""),
          note: String(x.note ?? "").slice(0, 150),
        };
      });
      const dt = (s: string) =>
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) &&
        Number.isFinite(Date.parse(s + "Z")) &&
        new Date(Date.parse(s + "Z")).toISOString().slice(0, 16) === s;
      if (
        blocks.some(
          (x) =>
            !x.id ||
            !Number.isInteger(x.room) ||
            x.room < 1 ||
            x.room > 9 ||
            !dt(x.start) ||
            !dt(x.end) ||
            x.start >= x.end,
        )
      ) {
        return reply({ error: "Kiểm tra phòng, ngày giờ bắt đầu và kết thúc." }, 400);
      }
      const blocksJson = JSON.stringify(blocks);
      const now = new Date().toISOString();
      const res = await db()
        .prepare(
          "INSERT INTO config(key,value) SELECT 'blocks',? WHERE NOT EXISTS (SELECT 1 FROM json_each(?) AS block JOIN bookings other ON other.room=CAST(json_extract(block.value,'$.room') AS INTEGER) WHERE " +
            activeBookingSql("other") +
            " AND other.start < json_extract(block.value,'$.end') AND other.end > json_extract(block.value,'$.start')) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(blocksJson, blocksJson, now)
        .run();
      if (!res.meta.changes) {
        return reply(
          {
            error:
              "Không thể lưu lịch khóa vì có phòng đang được khách giữ hoặc đã có booking trong khung giờ này. Vui lòng xử lý đơn hiện hữu trước.",
          },
          409,
        );
      }
    } else if (action === "deleteDocs") {
      const row = await db()
        .prepare("SELECT data FROM bookings WHERE id=?")
        .bind(String(b.id))
        .first<{ data: string }>();
      if (!row) return reply({ error: "Không tìm thấy yêu cầu." }, 404);
      const data = JSON.parse(row.data) as Record<string, unknown>;
      const docs = data.documents as Record<string, unknown> | undefined;
      if (docs && env.BUCKET) {
        const keys = Object.values(docs).filter(
          (k): k is string =>
            typeof k === "string" && k.startsWith("private-booking/" + String(b.id) + "/"),
        );
        await env.BUCKET.delete(keys);
        delete data.documents;
        await db()
          .prepare("UPDATE bookings SET data=? WHERE id=?")
          .bind(JSON.stringify(data), String(b.id))
          .run();
      }
    } else if (action === "createManualBooking") {
      const channel: BookingChannel = isBookingChannel(b.channel) ? b.channel : "zalo";
      const name = String(b.name ?? "").trim().slice(0, 100);
      const phone = String(b.phone ?? "").trim().slice(0, 50);
      const note = String(b.note ?? "").trim().slice(0, 1200);
      if (!name || phone.replace(/\D/g, "").length < 8) {
        return reply({ error: "Vui lòng nhập họ tên và số điện thoại khách hợp lệ." }, 400);
      }

      const roomId = Number(b.roomId ?? b.room);
      const cfg = await settings();
      const room = cfg.rooms.find((rm) => rm.id === roomId);
      if (!room || !Number.isInteger(roomId) || roomId < 1 || roomId > 9) {
        return reply({ error: "Vui lòng chọn phòng hợp lệ (Phòng 01 – 09)." }, 400);
      }
      if (!room.active) {
        return reply(
          {
            error: `${room.name} đang tạm ẩn đặt phòng. Vui lòng mở lại phòng trước khi tạo đơn.`,
          },
          400,
        );
      }

      const planId = typeof b.plan === "string" ? b.plan : "";
      if (!canBookPlan(room.id, planId)) {
        return reply(
          {
            error:
              room.id === 9
                ? "Phòng 09 chỉ nhận combo ngày đêm từ 14:00 – 11:00 hôm sau."
                : "Combo lưu trú không hợp lệ.",
          },
          400,
        );
      }

      const dateStr = typeof b.date === "string" ? b.date : "";
      const timeStr = typeof b.time === "string" ? b.time : "14:00";
      const p = period(dateStr, timeStr, planId);
      if (!p) {
        return reply({ error: "Ngày hoặc giờ nhận phòng không hợp lệ." }, 400);
      }

      const extraHours = validateExtraHours(b.extraHours ?? 0);
      if (extraHours === null) {
        return reply(
          { error: `Số giờ phụ thu thêm phải là số nguyên từ 0 đến ${MAX_EXTRA_HOURS}.` },
          400,
        );
      }

      const finalEnd = extraHours > 0 ? addMinutesLocalIso(p.end, extraHours * 60) : p.end;
      if (finalEnd <= vietnamNow()) {
        return reply(
          { error: "Khung giờ lưu trú đã qua, vui lòng chọn ngày giờ còn hiệu lực." },
          400,
        );
      }

      const guests = Number(b.guests ?? 2);
      if (!Number.isInteger(guests) || guests < 1 || guests > 100) {
        return reply({ error: "Số lượng khách không hợp lệ (1–100)." }, 400);
      }

      const price = room.prices[planId] ?? null;
      if (price == null || price <= 0) {
        return reply({ error: "Giá combo của phòng này chưa được cấu hình." }, 400);
      }

      const initialStatus =
        b.initialStatus === "pending" || b.initialStatus === "confirmed"
          ? b.initialStatus
          : "confirmed";

      const breakfast = planId === "daynight" ? breakfastItems(b.breakfast) : [];
      const breakfastTotal = breakfast.reduce((n, s) => n + s.price * s.quantity, 0);
      const bbqRequested = b.bbqRequested === true;
      const extras = [
        ...breakfast,
        ...(bbqRequested
          ? [
              {
                id: "bbq",
                name: "Tiệc BBQ – liên hệ báo giá riêng",
                price: null,
                unit: "tiệc",
                active: true,
                quantity: 1,
              },
            ]
          : []),
      ];

      const totals = calculateBookingTotals({
        roomPrice: price,
        breakfastTotal,
        extraHours,
      });

      const nowIso = new Date().toISOString();
      const redeemCreditId =
        typeof b.redeemCreditId === "string" ? b.redeemCreditId.trim() : "";
      let creditSourceRow: { id: string; status: string; data: string } | null = null;
      let creditAppliedAmount = 0;
      let creditAppliedCode = "";

      if (redeemCreditId) {
        creditSourceRow = await db()
          .prepare("SELECT id, status, data FROM bookings WHERE id = ?")
          .bind(redeemCreditId)
          .first<{ id: string; status: string; data: string }>();
        if (!creditSourceRow) {
          return reply({ error: "Không tìm thấy đơn bảo lưu được chọn." }, 404);
        }
        const srcParsed = JSON.parse(creditSourceRow.data) as Record<string, unknown>;
        const check = evaluateCreditRedemption(creditSourceRow.status, srcParsed, nowIso);
        if (!check.ok) {
          return reply({ error: check.error }, 422);
        }
        creditAppliedAmount = Math.min(totals.total, check.creditAmount);
        creditAppliedCode = check.creditCode;
      }

      const id = "INS-" + crypto.randomUUID().slice(0, 8).toUpperCase();
      const completionTokenHash = await sha256Hex(
        `manual:${id}:${crypto.randomUUID()}`,
      );
      const data = {
        source: channel,
        name,
        phone,
        note,
        guests,
        plan: plans.find((x) => x.id === planId)?.name ?? planId,
        planId,
        roomName: room.name,
        price,
        extras,
        breakfastTotal,
        bbqRequested,
        baseEnd: p.end,
        baseTotal: totals.baseTotal,
        extraHours: totals.extraHours,
        extraHourFee: totals.extraHourFee,
        surchargeAmount: totals.surchargeAmount,
        total: totals.total,
        paymentStatus: initialStatus === "confirmed" ? "paid_full" : "pending_review",
        stayStatus: "not_arrived",
        submittedAt: nowIso,
        completionTokenHash,
        createdBy: { id: actor.id, name: actor.name, role: actor.role },
        ...(redeemCreditId
          ? {
              creditAppliedFrom: redeemCreditId,
              creditAppliedCode,
              creditAppliedAmount,
            }
          : {}),
      };

      const insertRes = await db()
        .prepare(
          "INSERT INTO bookings(id,room,start,end,status,data,created) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM bookings other WHERE other.room=? AND " +
            activeBookingSql("other") +
            " AND " +
            bookingOverlapSql("other.start", "other.end", "?", "?") +
            ") AND " +
            noBlockOverlapSql("?", "?", "?"),
        )
        .bind(
          id,
          room.id,
          p.start,
          finalEnd,
          initialStatus,
          JSON.stringify(data),
          nowIso,
          room.id,
          nowIso,
          finalEnd,
          p.start,
          JSON.stringify(initialBlocks),
          room.id,
          finalEnd,
          p.start,
        )
        .run();

      if (!insertRes.meta.changes) {
        return reply(
          {
            error:
              TURNOVER_BUFFER_MINUTES > 0
                ? `Không thể tạo đơn vì ${room.name} đang được giữ, đã có lịch đặt (kể cả ${TURNOVER_BUFFER_MINUTES} phút dọn phòng) hoặc đang bị khóa trong khung giờ này.`
                : `Không thể tạo đơn vì ${room.name} đã có lịch đặt hoặc đang bị khóa trong khung giờ này.`,
          },
          409,
        );
      }

      if (redeemCreditId && creditSourceRow) {
        const srcParsed = JSON.parse(creditSourceRow.data) as Record<string, unknown>;
        const updatedCreditData = {
          ...srcParsed,
          creditUsedByBookingId: id,
          creditRedeemedAt: nowIso,
          creditRedeemedAmount: creditAppliedAmount,
        };
        const creditRes = await db()
          .prepare(
            "UPDATE bookings SET data = ? WHERE id = ? AND status = 'credit_reserved' AND COALESCE(json_extract(data,'$.creditUsedByBookingId'),'') = ''",
          )
          .bind(JSON.stringify(updatedCreditData), redeemCreditId)
          .run();
        if (!creditRes.meta.changes) {
          await db().prepare("DELETE FROM bookings WHERE id = ?").bind(id).run();
          return reply(
            { error: "Mã bảo lưu vừa được sử dụng bởi thao tác khác, vui lòng kiểm tra lại." },
            409,
          );
        }
      }

      return reply({ ok: true, id, status: initialStatus, total: totals.total }, 201);
    } else if (action === "surcharge") {
      if (typeof b.id !== "string" || !b.id) {
        return reply({ error: "Thiếu mã đơn đặt phòng." }, 400);
      }
      const extraHours = validateExtraHours(b.extraHours);
      if (extraHours === null) {
        return reply(
          { error: `Số giờ phụ thu thêm phải là số nguyên từ 0 đến ${MAX_EXTRA_HOURS}.` },
          400,
        );
      }
      const row = await db()
        .prepare("SELECT id, room, start, end, status, data FROM bookings WHERE id = ?")
        .bind(b.id)
        .first<{
          id: string;
          room: number | null;
          start: string;
          end: string;
          status: string;
          data: string;
        }>();
      if (!row) return reply({ error: "Không tìm thấy đơn đặt phòng." }, 404);
      if (row.room == null || !["pending", "confirmed"].includes(row.status)) {
        return reply(
          {
            error:
              "Chỉ áp dụng phụ thu thêm giờ cho đơn đặt phòng đang chờ đối soát hoặc đã xác nhận.",
          },
          422,
        );
      }

      const parsed = JSON.parse(row.data) as Record<string, unknown>;
      const baseEnd =
        typeof parsed.baseEnd === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(parsed.baseEnd)
          ? parsed.baseEnd
          : row.end;
      const extendCheckout = b.extendCheckout !== false;
      const nextEnd = extendCheckout
        ? addMinutesLocalIso(baseEnd, extraHours * 60)
        : extraHours === 0
          ? baseEnd
          : row.end;

      const totals = calculateBookingTotals({
        roomPrice: Number(parsed.price) || 0,
        breakfastTotal: Number(parsed.breakfastTotal) || 0,
        existingBaseTotal:
          typeof parsed.baseTotal === "number" ? parsed.baseTotal : undefined,
        extraHours,
      });
      const surchargeNote =
        typeof b.surchargeNote === "string"
          ? b.surchargeNote.trim().slice(0, 300)
          : typeof parsed.surchargeNote === "string"
            ? parsed.surchargeNote
            : "";

      const nextData = {
        ...parsed,
        baseEnd,
        baseTotal: totals.baseTotal,
        extraHours: totals.extraHours,
        extraHourFee: totals.extraHourFee,
        surchargeAmount: totals.surchargeAmount,
        surchargeExtendCheckout: extendCheckout,
        ...(surchargeNote ? { surchargeNote } : {}),
        total: totals.total,
      };

      const nowIso = new Date().toISOString();
      const res = await db()
        .prepare(
          "UPDATE bookings SET end = ?, data = ? WHERE id = ? AND status IN ('pending','confirmed') AND (room IS NULL OR (NOT EXISTS (SELECT 1 FROM bookings other WHERE other.id <> bookings.id AND other.room = bookings.room AND " +
            activeBookingSql("other") +
            " AND " +
            bookingOverlapSql("other.start", "other.end", "?", "bookings.start") +
            ") AND " +
            noBlockOverlapSql("bookings.room", "?", "bookings.start") +
            "))",
        )
        .bind(
          nextEnd,
          JSON.stringify(nextData),
          row.id,
          nowIso,
          nextEnd,
          JSON.stringify(initialBlocks),
          nextEnd,
        )
        .run();

      if (!res.meta.changes) {
        return reply(
          {
            error:
              TURNOVER_BUFFER_MINUTES > 0
                ? `Không thể gia hạn trả phòng đến ${nextEnd.slice(11, 16)} vì xung đột với đơn kế tiếp (kể cả ${TURNOVER_BUFFER_MINUTES} phút dọn phòng) hoặc lịch khóa phòng.`
                : `Không thể gia hạn trả phòng đến ${nextEnd.slice(11, 16)} vì xung đột với đơn kế tiếp hoặc lịch khóa phòng.`,
          },
          409,
        );
      }
      return reply({
        ok: true,
        end: nextEnd,
        extraHours: totals.extraHours,
        surchargeAmount: totals.surchargeAmount,
        total: totals.total,
      });
    } else if (action === "cancelWithCredit") {
      if (typeof b.id !== "string" || !b.id) {
        return reply({ error: "Thiếu mã đơn đặt phòng." }, 400);
      }
      const row = await db()
        .prepare("SELECT id, room, status, data FROM bookings WHERE id = ?")
        .bind(b.id)
        .first<{ id: string; room: number | null; status: string; data: string }>();
      if (!row) return reply({ error: "Không tìm thấy đơn đặt phòng." }, 404);
      const parsed = JSON.parse(row.data) as Record<string, unknown>;

      if (row.status === "holding" || !isCompletedRoomBooking(row.room, parsed)) {
        return reply(
          {
            error:
              "Không thể bảo lưu phiên giữ phòng chưa hoàn tất đặt phòng. Chỉ áp dụng bảo lưu 30 ngày cho đơn đã hoàn tất.",
          },
          422,
        );
      }

      const creditNote =
        typeof b.creditNote === "string" ? b.creditNote.trim().slice(0, 400) : "";

      if (row.status === "credit_reserved") {
        if (creditNote) {
          await db()
            .prepare("UPDATE bookings SET data = ? WHERE id = ?")
            .bind(JSON.stringify({ ...parsed, creditNote }), row.id)
            .run();
        }
        return reply({
          ok: true,
          status: "credit_reserved",
          creditCode: parsed.creditCode,
          creditAmount: parsed.creditAmount,
          creditExpiresAt: parsed.creditExpiresAt,
        });
      }

      const creditAmount = Math.max(0, Math.round(Number(parsed.total) || 0));
      if (creditAmount <= 0) {
        return reply(
          { error: "Đơn chưa có giá trị thanh toán xác định để tạo bảo lưu." },
          422,
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const creditCode =
        typeof parsed.creditCode === "string" && parsed.creditCode
          ? parsed.creditCode
          : buildCreditCode(row.id);
      const creditExpiresAt = computeCreditExpiryIso(nowMs, CANCEL_CREDIT_DAYS);

      const nextData = {
        ...parsed,
        paymentStatus: "credit_held",
        creditCode,
        creditAmount,
        creditExpiresAt,
        cancelledAt: nowIso,
        cancelledBy: { id: actor.id, name: actor.name, role: actor.role },
        ...(creditNote ? { creditNote } : {}),
      };

      await db()
        .prepare("UPDATE bookings SET status = 'credit_reserved', data = ? WHERE id = ?")
        .bind(JSON.stringify(nextData), row.id)
        .run();

      return reply({
        ok: true,
        status: "credit_reserved",
        creditCode,
        creditAmount,
        creditExpiresAt,
      });
    } else if (action === "stayStatus") {
      if (typeof b.id !== "string" || !b.id || !isStayStatus(b.stayStatus)) {
        return reply({ error: "Trạng thái lưu trú không hợp lệ." }, 400);
      }
      const row = await db()
        .prepare("SELECT id, room, status, data FROM bookings WHERE id = ?")
        .bind(b.id)
        .first<{ id: string; room: number | null; status: string; data: string }>();
      if (!row) return reply({ error: "Không tìm thấy đơn đặt phòng." }, 404);
      if (row.room == null || !["pending", "confirmed"].includes(row.status)) {
        return reply(
          { error: "Chỉ cập nhật nhận/trả phòng cho đơn phòng đang hiệu lực." },
          422,
        );
      }
      const parsed = JSON.parse(row.data) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const nextData = {
        ...parsed,
        stayStatus: b.stayStatus,
        ...(b.stayStatus === "checked_in" ? { checkedInAt: nowIso } : {}),
        ...(b.stayStatus === "checked_out" ? { checkedOutAt: nowIso } : {}),
      };
      await db()
        .prepare("UPDATE bookings SET data = ? WHERE id = ?")
        .bind(JSON.stringify(nextData), row.id)
        .run();

      if (b.stayStatus === "checked_out") {
        const currentRoom = (await settings()).rooms.find((rm) => rm.id === row.room);
        if (currentRoom && currentRoom.cleanStatus !== "maintenance") {
          const markedDirty = {
            ...currentRoom,
            cleanStatus: "dirty" as const,
            cleanUpdatedAt: nowIso,
          };
          await db()
            .prepare(
              "INSERT INTO rooms(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            )
            .bind(currentRoom.id, JSON.stringify(markedDirty))
            .run();
        }
      }
    } else if (action === "status") {
      if (
        typeof b.status !== "string" ||
        !["confirmed", "cancelled", "pending"].includes(b.status) ||
        typeof b.id !== "string" ||
        !b.id
      ) {
        return reply({ error: "Trạng thái không hợp lệ." }, 400);
      }
      const target = await db()
        .prepare("SELECT room,status,data FROM bookings WHERE id=?")
        .bind(b.id)
        .first<{ room: number | null; status: string; data: string }>();
      const targetData = target
        ? (JSON.parse(target.data) as Record<string, unknown>)
        : null;

      if (
        target &&
        target.status === "credit_reserved" &&
        typeof targetData?.creditUsedByBookingId === "string" &&
        targetData.creditUsedByBookingId
      ) {
        return reply(
          {
            error: `Khoản bảo lưu của đơn này đã được cấn trừ cho đơn ${targetData.creditUsedByBookingId}, không thể thay đổi trạng thái đơn cũ.`,
          },
          422,
        );
      }

      if (b.status !== "cancelled") {
        if (
          target &&
          target.status !== "holding" &&
          targetData &&
          !isCompletedRoomBooking(target.room, targetData)
        ) {
          return reply(
            {
              error:
                "Không thể xác nhận phiên giữ phòng đã hủy vì khách chưa hoàn tất thông tin đặt phòng. Vui lòng tạo yêu cầu đặt phòng mới.",
            },
            422,
          );
        }
      }

      const now = new Date().toISOString();
      if (target && target.status === "credit_reserved" && targetData) {
        const cleanedData = Object.fromEntries(
          Object.entries(targetData).filter(
            ([k]) =>
              k !== "creditExpiresAt" &&
              k !== "creditAmount" &&
              k !== "creditNote",
          ),
        );
        const restoredData = {
          ...cleanedData,
          paymentStatus:
            b.status === "confirmed"
              ? "paid_full"
              : b.status === "pending"
                ? "pending_review"
                : "unpaid",
        };
        const res = await db()
          .prepare(
            "UPDATE bookings SET status=?, data=? WHERE id=? AND status<>'holding' AND (?='cancelled' OR (" +
              completedBookingSql() +
              " AND (room IS NULL OR (NOT EXISTS (SELECT 1 FROM bookings other WHERE other.id<>bookings.id AND other.room=bookings.room AND " +
              activeBookingSql("other") +
              " AND " +
              bookingOverlapSql("other.start", "other.end", "bookings.end", "bookings.start") +
              ") AND " +
              noBlockOverlapSql("bookings.room", "bookings.end", "bookings.start") +
              "))))",
          )
          .bind(
            b.status,
            JSON.stringify(restoredData),
            b.id,
            b.status,
            now,
            JSON.stringify(initialBlocks),
          )
          .run();
        if (!res.meta.changes) return reply({ error: CONFLICT_MSG }, 409);
      } else {
        const res = await db()
          .prepare(
            "UPDATE bookings SET status=? WHERE id=? AND status<>'holding' AND (?='cancelled' OR (" +
              completedBookingSql() +
              " AND (room IS NULL OR (NOT EXISTS (SELECT 1 FROM bookings other WHERE other.id<>bookings.id AND other.room=bookings.room AND " +
              activeBookingSql("other") +
              " AND " +
              bookingOverlapSql("other.start", "other.end", "bookings.end", "bookings.start") +
              ") AND " +
              noBlockOverlapSql("bookings.room", "bookings.end", "bookings.start") +
              "))))",
          )
          .bind(b.status, b.id, b.status, now, JSON.stringify(initialBlocks))
          .run();
        if (!res.meta.changes) return reply({ error: CONFLICT_MSG }, 409);
      }
    } else if (action === "createUser") {
      const email =
        typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      const name = typeof b.name === "string" ? b.name.trim() : "";
      const role = b.role;
      if (!email || !/^[a-z0-9._@-]{3,120}$/.test(email)) {
        return reply({ error: "Tên đăng nhập không hợp lệ (3–120 ký tự: chữ, số, ., _, -, @)." }, 400);
      }
      if (!name || name.length > 80) {
        return reply({ error: "Vui lòng nhập họ tên nhân sự (tối đa 80 ký tự)." }, 400);
      }
      if (!isStaffRole(role)) {
        return reply({ error: "Vai trò phân quyền không hợp lệ." }, 400);
      }
      const pwError = validatePasswordInput(b.password);
      if (pwError) return reply({ error: pwError }, 400);

      const duplicate = await db()
        .prepare("SELECT id FROM users WHERE email = ?")
        .bind(email)
        .first<{ id: string }>();
      if (duplicate) {
        return reply({ error: "Tên đăng nhập này đã tồn tại trong hệ thống." }, 409);
      }

      const passwordHash = await hashPassword(String(b.password));
      const userId = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const now = new Date().toISOString();
      await db()
        .prepare(
          "INSERT INTO users (id, email, name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
        )
        .bind(userId, email, name, role, passwordHash, now)
        .run();
    } else if (action === "updateUser") {
      const userId = typeof b.userId === "string" ? b.userId.trim() : "";
      if (!userId) return reply({ error: "Thiếu mã tài khoản nhân sự." }, 400);

      const existing = await db()
        .prepare("SELECT id, email, name, role, active, created_at FROM users WHERE id = ?")
        .bind(userId)
        .first<DbUserRow>();
      if (!existing) return reply({ error: "Không tìm thấy tài khoản nhân sự." }, 404);

      const nextName =
        typeof b.name === "string" && b.name.trim()
          ? b.name.trim().slice(0, 80)
          : existing.name;
      const nextRole: StaffRole =
        b.role !== undefined
          ? isStaffRole(b.role)
            ? b.role
            : (() => {
                throw new Error("INVALID_ROLE");
              })()
          : isStaffRole(existing.role)
            ? existing.role
            : "staff";
      const nextActive =
        typeof b.active === "boolean" ? (b.active ? 1 : 0) : Number(existing.active);

      if (existing.id === actor.id && (nextActive === 0 || nextRole !== "owner")) {
        return reply(
          {
            error:
              "Không thể tự khóa hoặc hạ quyền tài khoản Chủ homestay đang đăng nhập.",
          },
          422,
        );
      }

      if (
        existing.role === "owner" &&
        Number(existing.active) === 1 &&
        (nextActive === 0 || nextRole !== "owner")
      ) {
        const remain = await db()
          .prepare(
            "SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner' AND active = 1 AND id <> ?",
          )
          .bind(existing.id)
          .first<{ cnt: number }>();
        if (Number(remain?.cnt ?? 0) < 1) {
          return reply(
            {
              error:
                "Hệ thống phải giữ ít nhất một tài khoản Chủ homestay đang hoạt động.",
            },
            422,
          );
        }
      }

      let nextPasswordHash: string | null = null;
      if (typeof b.password === "string" && b.password.length > 0) {
        const pwError = validatePasswordInput(b.password);
        if (pwError) return reply({ error: pwError }, 400);
        nextPasswordHash = await hashPassword(b.password);
      }

      if (nextPasswordHash) {
        await db()
          .prepare(
            "UPDATE users SET name = ?, role = ?, active = ?, password_hash = ? WHERE id = ?",
          )
          .bind(nextName, nextRole, nextActive, nextPasswordHash, existing.id)
          .run();
      } else {
        await db()
          .prepare("UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?")
          .bind(nextName, nextRole, nextActive, existing.id)
          .run();
      }

      if (
        nextActive === 0 ||
        nextRole !== existing.role ||
        nextPasswordHash !== null
      ) {
        await revokeUserSessions(db(), existing.id);
      }
    }

    return reply({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message === "INVALID_ROLE") {
      return reply({ error: "Vai trò phân quyền không hợp lệ." }, 400);
    }
    return reply({ error: "Không lưu được thay đổi." }, 500);
  }
}
