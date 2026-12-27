"use client";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { InspireBrand } from "@/components/inspire-brand";
import {
  addMinutesLocalIso,
  effectiveBookingEnd,
  hasRoomConflict,
  type BusySlot,
} from "@/lib/domain/availability";
import { type OwnerReportSummary } from "@/lib/domain/reports";
import {
  amenities,
  breakfastMenu,
   breakfastPrice,
  canBookPlan,
  dateLabel,
  defaultBedSize,
  defaults,
  defaultServices,
  initialBlocks,
  maxRoomPhotos,
  money,
  period,
  plans,
  roomPhotos,
  vietnamNow,
  type Block,
  type Room,
  type Service,
} from "@/lib/inspire";
import {
  BOOKING_CHANNELS,
  BOOKING_CHANNEL_LABELS,
  CANCEL_CREDIT_DAYS,
  EXTRA_HOUR_FEE,
  MAX_EXTRA_HOURS,
  PASSWORD_MIN_LENGTH,
  ROOM_CLEAN_LABELS,
  ROOM_CLEAN_STATUSES,
  SALES_PHONE_LABEL,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  STAY_STATUS_LABELS,
  TURNOVER_BUFFER_MINUTES,
  type BookingChannel,
  type RoomCleanStatus,
  type StaffRole,
} from "@/lib/policies";

type StayStatusKey = keyof typeof STAY_STATUS_LABELS;
type BookingExtra = { id: string; name: string; quantity: number; price: number | null };

type AdminBooking = {
  id: string;
  room: number | null;
  start: string;
  end: string;
  status: string;
  created: string;
  data: {
    source?: BookingChannel;
    roomName: string;
    plan: string;
    planId?: string;
    name: string;
    phone: string;
    guests: number;
    price: number | null;
    baseEnd?: string;
    baseTotal?: number | null;
    breakfastTotal?: number;
    extraHours?: number;
    extraHourFee?: number;
    surchargeAmount?: number;
    surchargeExtendCheckout?: boolean;
    surchargeNote?: string;
    total: number | null;
    paymentStatus?: string;
    stayStatus?: StayStatusKey;
    holdExpires?: string;
    hasDocuments?: boolean;
    isIncompleteHold?: boolean;
    creditCode?: string;
    creditAmount?: number;
    creditExpiresAt?: string;
    creditNote?: string;
    creditUsedByBookingId?: string;
    creditAppliedFrom?: string;
    creditAppliedCode?: string;
    creditAppliedAmount?: number;
    extras: BookingExtra[];
    note?: string;
  };
};

type AdminActor = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  source: "session" | "chatgpt_sites" | "dev_mock";
  permissions: string[];
};

type StaffUserItem = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  active: boolean;
  createdAt: string;
};

type AdminDataResponse = {
  actor?: AdminActor;
  rooms: Room[];
  services: Service[];
  bookings: AdminBooking[];
  blocks?: Block[];
  users?: StaffUserItem[];
  claimable?: boolean;
  error?: string;
};

type ApiResult = {
  ok?: boolean;
  id?: string;
  error?: string;
  url?: string;
};

type AdminAction =
  | { action: "claim" }
  | { action: "room"; room: Room }
  | { action: "cleanRoom"; roomId: number; cleanStatus: RoomCleanStatus }
  | { action: "services"; services: Service[] }
  | { action: "blocks"; blocks: Block[] }
  | { action: "deleteDocs"; id: string }
  | { action: "status"; id: string; status: string }
  | {
      action: "surcharge";
      id: string;
      extraHours: number;
      extendCheckout: boolean;
    }
  | { action: "cancelWithCredit"; id: string; creditNote?: string }
  | { action: "stayStatus"; id: string; stayStatus: StayStatusKey }
  | {
      action: "createManualBooking";
      channel: BookingChannel;
      roomId: number;
      plan: string;
      date: string;
      time: string;
      name: string;
      phone: string;
      guests: number;
      note: string;
      extraHours: number;
      initialStatus: "confirmed" | "pending";
      breakfast: Record<string, number>;
      bbqRequested: boolean;
      redeemCreditId?: string;
    }
  | {
      action: "createUser";
      name: string;
      email: string;
      role: StaffRole;
      password: string;
    }
  | {
      action: "updateUser";
      userId: string;
      name?: string;
      role?: StaffRole;
      active?: boolean;
      password?: string;
    };

const labels: Record<string, string> = {
  holding: "Đang giữ phòng",
  pending: "Chờ đối soát / xác nhận",
  confirmed: "Đã xác nhận",
  credit_reserved: `Bảo lưu ${CANCEL_CREDIT_DAYS} ngày`,
  cancelled: "Đã hủy",
};

const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);
const EXTRA_HOUR_OPTIONS = Array.from({ length: MAX_EXTRA_HOURS + 1 }, (_, i) => i);

function shiftDateIso(dateStr: string, deltaDays: number): string {
  const ms = Date.parse(dateStr + "T00:00Z");
  if (!Number.isFinite(ms)) return dateStr;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function clampSegmentPercent(
  segStartMs: number,
  segEndMs: number,
  dayStartMs: number,
  dayEndMs: number,
): { leftPct: number; widthPct: number } | null {
  if (segStartMs >= dayEndMs || segEndMs <= dayStartMs) return null;
  const s = Math.max(segStartMs, dayStartMs);
  const e = Math.min(segEndMs, dayEndMs);
  if (e <= s) return null;
  return {
    leftPct: ((s - dayStartMs) / 86_400_000) * 100,
    widthPct: Math.max(1.2, ((e - s) / 86_400_000) * 100),
  };
}

export default function Admin() {
  const [actor, setActor] = useState<AdminActor | null>(null);
  const [rooms, setRooms] = useState<Room[]>(defaults);
  const [blocks, setBlocks] = useState<Block[]>(initialBlocks);
  const [services, setServices] = useState<Service[]>(defaultServices);
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [users, setUsers] = useState<StaffUserItem[]>([]);
  const [tab, setTab] = useState("timeline");
  const [active, setActive] = useState(1);
  const [status, setStatus] = useState("all");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [claimable, setClaimable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Wall-clock reference in Vietnam time (lazy init for React 19 hook purity)
  const [vnNowStr, setVnNowStr] = useState(() => vietnamNow());
  const [nowIsoRef, setNowIsoRef] = useState(() => new Date().toISOString());

  // Timeline & inspector state
  const [timelineDate, setTimelineDate] = useState(() => vietnamNow().slice(0, 10));
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  // Manual multi-channel booking form state
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualChannel, setManualChannel] = useState<BookingChannel>("zalo");
  const [manualRoomId, setManualRoomId] = useState(1);
  const [manualPlan, setManualPlan] = useState("daynight");
  const [manualDate, setManualDate] = useState(() => vietnamNow().slice(0, 10));
  const [manualTime, setManualTime] = useState("14:00");
  const [manualExtraHours, setManualExtraHours] = useState(0);
  const [manualInitialStatus, setManualInitialStatus] = useState<"confirmed" | "pending">(
    "confirmed",
  );
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [manualGuests, setManualGuests] = useState(2);
  const [manualNote, setManualNote] = useState("");
  const [manualBreakfast, setManualBreakfast] = useState<Record<string, number>>({});
  const [manualBbq, setManualBbq] = useState(false);
  const [manualRedeemCreditId, setManualRedeemCreditId] = useState("");

  // Per-booking surcharge draft controls
  const [surchargeDrafts, setSurchargeDrafts] = useState<
    Record<string, { hours: number; extend: boolean }>
  >({});

  // Standalone login state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Staff management form state (owner only)
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserRole, setNewUserRole] = useState<StaffRole>("receptionist");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [resetPasswords, setResetPasswords] = useState<Record<string, string>>({});

  // Owner-only revenue & occupancy report state
  const [reportFrom, setReportFrom] = useState(() => vietnamNow().slice(0, 8) + "01");
  const [reportTo, setReportTo] = useState(() => vietnamNow().slice(0, 10));
  const [reportData, setReportData] = useState<OwnerReportSummary | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");

  // In-app live booking notification state (owner & receptionist)
  const [seenAlertIds, setSeenAlertIds] = useState<string[]>([]);

  const r = rooms.find((x) => x.id === active) ?? rooms[0];
  const hasPerm = (perm: string) => !!actor?.permissions.includes(perm);

  const availableTabs: Array<[string, string]> = [
    ...(hasPerm("schedule:view")
      ? ([["timeline", "Lịch 9 phòng"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("orders:view_pii")
      ? ([["orders", "Yêu cầu đặt"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("rooms:clean")
      ? ([["cleaning", "Dọn phòng"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("reports:view")
      ? ([["reports", "Báo cáo"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("blocks:manage")
      ? ([["blocks", "Lịch khóa phòng"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("rooms:manage")
      ? ([["rooms", "Phòng & giá"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("services:manage")
      ? ([["services", "Dịch vụ"]] as Array<[string, string]>)
      : []),
    ...(hasPerm("users:manage")
      ? ([["users", "Nhân sự"]] as Array<[string, string]>)
      : []),
  ];
  const activeTab = availableTabs.some(([k]) => k === tab)
    ? tab
    : (availableTabs[0]?.[0] ?? "timeline");

  useEffect(() => {
    const timer = window.setInterval(() => {
      setVnNowStr(vietnamNow());
      setNowIsoRef(new Date().toISOString());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Poll new guest bookings every 20s for owner & receptionist notifications
  useEffect(() => {
    if (!ready || !actor?.permissions.includes("orders:view_pii")) return;
    let cancelled = false;
    const pollTimer = window.setInterval(async () => {
      try {
        const res = await fetch("/api/admin", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const x = (await res.json()) as AdminDataResponse;
        if (cancelled) return;
        setBookings(x.bookings);
        setRooms(x.rooms);
        setBlocks(x.blocks ?? initialBlocks);
        setNowIsoRef(new Date().toISOString());
      } catch {
        // Ignore transient polling errors.
      }
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [ready, actor]);

  async function load(clearNotice = true) {
    setLoading(true);
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      const x = (await res.json()) as AdminDataResponse;
      if (!res.ok) {
        setActor(null);
        setClaimable(!!x.claimable);
        setReady(false);
        if (clearNotice) setNotice("");
        return;
      }
      setActor(x.actor ?? null);
      setRooms(x.rooms);
      setServices(x.services);
      setBookings(x.bookings);
      setBlocks(x.blocks ?? initialBlocks);
      setUsers(x.users ?? []);
      setVnNowStr(vietnamNow());
      setNowIsoRef(new Date().toISOString());
      setReady(true);
      if (clearNotice) setNotice("");
    } catch {
      setNotice("Không tải được dữ liệu.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin", { cache: "no-store" });
        const x = (await res.json()) as AdminDataResponse;
        if (cancelled) return;
        if (!res.ok) {
          setActor(null);
          setClaimable(!!x.claimable);
          setReady(false);
          return;
        }
        setActor(x.actor ?? null);
        setRooms(x.rooms);
        setServices(x.services);
        setBookings(x.bookings);
        setBlocks(x.blocks ?? initialBlocks);
        setUsers(x.users ?? []);
        setReady(true);
        setNotice("");
      } catch {
        if (!cancelled) setNotice("Không tải được dữ liệu.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadReport(from = reportFrom, to = reportTo) {
    setReportLoading(true);
    setReportError("");
    try {
      const qs = new URLSearchParams({ from, to });
      const res = await fetch(`/api/admin/reports?${qs.toString()}`, {
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        report?: OwnerReportSummary;
        error?: string;
      };
      if (!res.ok || !payload.report) {
        setReportData(null);
        setReportError(payload.error || "Không tải được báo cáo.");
        return;
      }
      setReportData(payload.report);
    } catch {
      setReportError("Không thể kết nối máy chủ báo cáo.");
    } finally {
      setReportLoading(false);
    }
  }

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAuthSubmitting(true);
    setNotice("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: loginEmail,
          password: loginPassword,
        }),
      });
      const x = (await res.json()) as ApiResult;
      if (!res.ok) {
        setNotice(x.error || "Đăng nhập không thành công.");
        return;
      }
      setLoginPassword("");
      await load();
    } catch {
      setNotice("Không thể kết nối máy chủ xác thực.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    setAuthSubmitting(true);
    setNotice("");
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
    } catch {
      // Proceed to clear client state even if network glitches.
    } finally {
      setAuthSubmitting(false);
    }
    setActor(null);
    setReady(false);
    setBookings([]);
    setUsers([]);
    setReportData(null);
    setNotice("Đã đăng xuất khỏi phiên quản trị.");
  }

  async function update(
    body: AdminAction,
    reload = true,
    customSuccess = "Đã lưu thành công.",
  ): Promise<ApiResult | null> {
    setSaving(true);
    setNotice("");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const x = (await res.json()) as ApiResult;
      if (!res.ok) {
        if (res.status === 409 || res.status === 422 || res.status === 403) {
          await load(false);
        }
        throw Error(x.error || "Không lưu được thay đổi.");
      }
      if (reload) await load(false);
      setNotice(customSuccess);
      return x;
    } catch (e) {
      setNotice((e as Error).message);
      return null;
    } finally {
      setSaving(false);
    }
  }

  function openManualBookingFor(opts?: {
    roomId?: number;
    date?: string;
    creditBooking?: AdminBooking;
  }) {
    const targetRoom = opts?.roomId ?? manualRoomId;
    setManualRoomId(targetRoom);
    if (targetRoom === 9) {
      setManualPlan("daynight");
      setManualTime("14:00");
    }
    if (opts?.date) setManualDate(opts.date);
    if (opts?.creditBooking) {
      setManualRedeemCreditId(opts.creditBooking.id);
      setManualName(opts.creditBooking.data.name || "");
      setManualPhone(opts.creditBooking.data.phone || "");
      setManualChannel("phone");
    }
    setShowManualForm(true);
  }

  async function handleCreateManualBooking(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = await update(
      {
        action: "createManualBooking",
        channel: manualChannel,
        roomId: manualRoomId,
        plan: manualPlan,
        date: manualDate,
        time: manualTime,
        name: manualName,
        phone: manualPhone,
        guests: manualGuests,
        note: manualNote,
        extraHours: manualExtraHours,
        initialStatus: manualInitialStatus,
        breakfast: manualPlan === "daynight" ? manualBreakfast : {},
        bbqRequested: manualBbq,
        ...(manualRedeemCreditId ? { redeemCreditId: manualRedeemCreditId } : {}),
      },
      true,
      "Đã tạo đơn đặt phòng thủ công thành công.",
    );
    if (res) {
      setManualName("");
      setManualPhone("");
      setManualNote("");
      setManualExtraHours(0);
      setManualBreakfast({});
      setManualBbq(false);
      setManualRedeemCreditId("");
      setShowManualForm(false);
      if (res.id) setSelectedBookingId(res.id);
    }
  }

  async function handleCreateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await update({
      action: "createUser",
      name: newUserName,
      email: newUserEmail,
      role: newUserRole,
      password: newUserPassword,
    });
    if (ok) {
      setNewUserName("");
      setNewUserEmail("");
      setNewUserRole("receptionist");
      setNewUserPassword("");
    }
  }

  function patch(p: Partial<Room>) {
    setRooms((rs) => rs.map((x) => (x.id === active ? { ...x, ...p } : x)));
  }

  const photos = roomPhotos(r);

  async function compress(file: File): Promise<Blob> {
    if (!file.type.startsWith("image/") && !/\.(heic|heif|jpg|jpeg|png|webp)$/i.test(file.name)) {
      throw Error("Tệp không phải ảnh.");
    }
    const url = URL.createObjectURL(file);
    try {
      const im = new Image();
      await new Promise<void>((resolve, reject) => {
        im.onload = () => resolve();
        im.onerror = () => reject(Error("Không đọc được ảnh. Hãy dùng JPG, PNG hoặc WebP."));
        im.src = url;
      });
      const canvas = document.createElement("canvas");
      const ratio = Math.min(1, 1600 / Math.max(im.width, im.height));
      canvas.width = Math.max(1, Math.round(im.width * ratio));
      canvas.height = Math.max(1, Math.round(im.height * ratio));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.8),
      );
      if (!blob || blob.size > 1500000) {
        throw Error("Ảnh quá lớn, vui lòng chọn ảnh nhỏ hơn.");
      }
      return blob;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function upload(files: File[]) {
    const roomId = active;
    const spare = maxRoomPhotos - photos.length;
    if (!spare) {
      setNotice("Phòng đã đủ " + maxRoomPhotos + " ảnh.");
      return;
    }
    setUploading(true);
    setNotice("Đang tải ảnh…");
    let done = 0;
    const errors: string[] = [];
    try {
      for (const file of files.slice(0, spare)) {
        try {
          const blob = await compress(file);
          const res = await fetch("/api/room-photo?room=" + roomId, {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: blob,
          });
          const result = (await res.json()) as ApiResult;
          if (!res.ok || typeof result.url !== "string" || !result.url) {
            throw Error(result.error || "Tải ảnh thất bại.");
          }
          const photoUrl = result.url;
          setRooms((rs) =>
            rs.map((x) =>
              x.id === roomId ? { ...x, photo: "", photos: [...roomPhotos(x), photoUrl] } : x,
            ),
          );
          done++;
        } catch (e) {
          errors.push(file.name + ": " + ((e as Error).message || "Không tải được ảnh."));
        }
      }
      setNotice(
        (done ? "Đã tải " + done + " ảnh. Bấm Lưu phòng để hiển thị trên website. " : "") +
          (files.length > spare ? "Đã đạt giới hạn " + maxRoomPhotos + " ảnh. " : "") +
          (errors.length ? errors.join(" · ") : ""),
      );
    } finally {
      setUploading(false);
    }
  }

  // Active room bookings (occupying schedule)
  const activeRoomBookings = bookings.filter(
    (b) =>
      b.room != null &&
      (b.status === "confirmed" ||
        b.status === "pending" ||
        (b.status === "holding" && (!b.data.holdExpires || b.data.holdExpires > nowIsoRef))),
  );

  const busySlotsForPreview: BusySlot[] = [
    ...activeRoomBookings.map((b) => ({
      room: Number(b.room),
      start: b.start,
      end: b.end,
      kind: "booking" as const,
    })),
    ...blocks.map((blk) => ({
      room: blk.room,
      start: blk.start,
      end: blk.end,
      kind: "block" as const,
    })),
  ];

  // Eligible 30-day credit bookings for redemption dropdown
  const eligibleCredits = bookings.filter(
    (b) =>
      b.status === "credit_reserved" &&
      !b.data.creditUsedByBookingId &&
      typeof b.data.creditExpiresAt === "string" &&
      b.data.creditExpiresAt > nowIsoRef &&
      (b.data.creditAmount ?? 0) > 0,
  );

  // Manual booking live calculation
  const manualRoomObj = rooms.find((rm) => rm.id === manualRoomId) ?? rooms[0];
  const manualEffectivePlan =
    manualRoomId === 9 && manualPlan !== "daynight" ? "daynight" : manualPlan;
  const manualBasePeriod = period(manualDate, manualTime, manualEffectivePlan);
  const manualFinalEnd = manualBasePeriod
    ? manualExtraHours > 0
      ? addMinutesLocalIso(manualBasePeriod.end, manualExtraHours * 60)
      : manualBasePeriod.end
    : null;
  const manualBufferedEnd = manualFinalEnd
    ? effectiveBookingEnd(manualFinalEnd, TURNOVER_BUFFER_MINUTES)
    : null;
  const manualHasConflict =
    manualBasePeriod && manualFinalEnd
      ? hasRoomConflict(
          manualRoomId,
          { start: manualBasePeriod.start, end: manualFinalEnd },
          busySlotsForPreview,
          TURNOVER_BUFFER_MINUTES,
        )
      : false;
  const manualRoomPrice = manualRoomObj.prices[manualEffectivePlan] ?? 0;
  const manualBreakfastCount =
    manualEffectivePlan === "daynight"
      ? breakfastMenu.reduce((sum, item) => sum + (Number(manualBreakfast[item.id]) || 0), 0)
      : 0;
  const manualBreakfastTotal = manualBreakfastCount * breakfastPrice;
  const manualSurchargeTotal = manualExtraHours * EXTRA_HOUR_FEE;
  const manualGrandTotal = manualRoomPrice + manualBreakfastTotal + manualSurchargeTotal;

  // Timeline day boundaries
  const dayStartMs = Date.parse(timelineDate + "T00:00Z");
  const dayEndMs = dayStartMs + 86_400_000;
  const todayVnDate = vnNowStr.slice(0, 10);
  const nowLinePct =
    timelineDate === todayVnDate && Number.isFinite(dayStartMs)
      ? Math.max(
          0,
          Math.min(100, ((Date.parse(vnNowStr + "Z") - dayStartMs) / 86_400_000) * 100),
        )
      : null;

  const selectedBooking = selectedBookingId
    ? bookings.find((b) => b.id === selectedBookingId) ?? null
    : null;

  const filtered = bookings.filter((b) => status === "all" || b.status === status);

  function renderSurchargeAndCreditControls(b: AdminBooking) {
    const canUpdate = hasPerm("orders:update_status");
    if (!canUpdate || b.room == null) return null;

    const currentExtra = b.data.extraHours ?? 0;
    const currentExtend = b.data.surchargeExtendCheckout !== false;
    const draft = surchargeDrafts[b.id] ?? { hours: currentExtra, extend: currentExtend };
    const isActiveOrder = b.status === "pending" || b.status === "confirmed";
    const isCompletedOrder = !b.data.isIncompleteHold && b.status !== "holding";

    return (
      <div className="ops-controls">
        {isActiveOrder && (
          <div className="ops-row">
            <label className="ops-inline-field">
              Nhận / trả phòng
              <select
                value={b.data.stayStatus ?? "not_arrived"}
                disabled={saving}
                onChange={(e) =>
                  update(
                    {
                      action: "stayStatus",
                      id: b.id,
                      stayStatus: e.target.value as StayStatusKey,
                    },
                    true,
                    "Đã cập nhật trạng thái lưu trú.",
                  )
                }
              >
                {(Object.entries(STAY_STATUS_LABELS) as Array<[StayStatusKey, string]>).map(
                  ([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            <div className="ops-surcharge-box">
              <label className="ops-inline-field">
                Phụ thu thêm giờ ({money(EXTRA_HOUR_FEE)}/giờ)
                <select
                  value={draft.hours}
                  disabled={saving}
                  onChange={(e) =>
                    setSurchargeDrafts((prev) => ({
                      ...prev,
                      [b.id]: { ...draft, hours: Number(e.target.value) },
                    }))
                  }
                >
                  {EXTRA_HOUR_OPTIONS.map((hr) => (
                    <option key={hr} value={hr}>
                      {hr === 0 ? "Không phụ thu (0 giờ)" : `+${hr} giờ (+${money(hr * EXTRA_HOUR_FEE)})`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="toggle ops-check">
                <input
                  type="checkbox"
                  checked={draft.extend}
                  disabled={saving}
                  onChange={(e) =>
                    setSurchargeDrafts((prev) => ({
                      ...prev,
                      [b.id]: { ...draft, extend: e.target.checked },
                    }))
                  }
                />
                Cập nhật giờ trả phòng trên lịch
              </label>
              <button
                type="button"
                className="secondary"
                disabled={
                  saving || (draft.hours === currentExtra && draft.extend === currentExtend)
                }
                onClick={() =>
                  update(
                    {
                      action: "surcharge",
                      id: b.id,
                      extraHours: draft.hours,
                      extendCheckout: draft.extend,
                    },
                    true,
                    "Đã cập nhật phụ thu thêm giờ và kiểm tra lịch phòng.",
                  )
                }
              >
                Lưu phụ thu
              </button>
            </div>
          </div>
        )}

        {isActiveOrder && isCompletedOrder && (
          <div className="ops-credit-trigger">
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => {
                if (
                  window.confirm(
                    `Hủy đơn ${b.id} theo chính sách không hoàn tiền và bảo lưu ${money(b.data.total)} trong ${CANCEL_CREDIT_DAYS} ngày?\n\nPhòng sẽ được giải phóng lịch ngay lập tức.`,
                  )
                ) {
                  update(
                    { action: "cancelWithCredit", id: b.id },
                    true,
                    `Đã chuyển đơn ${b.id} sang bảo lưu ${CANCEL_CREDIT_DAYS} ngày và giải phóng lịch phòng.`,
                  );
                }
              }}
            >
              Hủy & Bảo lưu {CANCEL_CREDIT_DAYS} ngày
            </button>
          </div>
        )}

        {b.status === "credit_reserved" && (
          <div className="credit-summary-box">
            <strong>
              Mã bảo lưu: {b.data.creditCode ?? `BL-${b.id.replace(/^INS-/, "")}`} ·{" "}
              {money(b.data.creditAmount ?? b.data.total)}
            </strong>
            <p>
              Hạn sử dụng ({CANCEL_CREDIT_DAYS} ngày):{" "}
              {b.data.creditExpiresAt
                ? new Date(b.data.creditExpiresAt).toLocaleDateString("vi-VN", {
                    timeZone: "Asia/Ho_Chi_Minh",
                  })
                : "—"}{" "}
              · Liên hệ đổi lịch: {SALES_PHONE_LABEL}
            </p>
            {b.data.creditUsedByBookingId ? (
              <p className="fine">
                Đã cấn trừ sang đơn mới: <b>{b.data.creditUsedByBookingId}</b>
              </p>
            ) : b.data.creditExpiresAt && b.data.creditExpiresAt <= nowIsoRef ? (
              <p className="fine">Khoản bảo lưu này đã quá hạn {CANCEL_CREDIT_DAYS} ngày.</p>
            ) : (
              hasPerm("orders:create_manual") && (
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() => openManualBookingFor({ creditBooking: b })}
                >
                  Dùng bảo lưu tạo đơn mới
                </button>
              )
            )}
          </div>
        )}
      </div>
    );
  }

  const roleLabel = actor ? STAFF_ROLE_LABELS[actor.role] : "";
  const displayActorBadge = actor
    ? actor.name.trim().toLowerCase() === roleLabel.trim().toLowerCase()
      ? roleLabel
      : `${actor.name} · ${roleLabel}`
    : "";

  return (
    <>
      <header className="top admin-topbar">
        <InspireBrand href="/" />
        <div className="admin-topbar-right">
          {ready && actor && (
            <span className="role-pill" title={`Tài khoản: ${actor.email}`}>
              {displayActorBadge}
            </span>
          )}
          <Link href="/" className="admin-link">
            Xem trang đặt phòng
          </Link>
          {ready &&
            (actor?.source === "chatgpt_sites" || actor?.source === "dev_mock" ? (
              <a
                className="secondary admin-logout-btn"
                target="_top"
                href="/signout-with-chatgpt?return_to=%2Fadmin"
              >
                Đăng xuất
              </a>
            ) : (
              <button
                type="button"
                className="secondary admin-logout-btn"
                disabled={uploading || saving || authSubmitting}
                onClick={handleLogout}
              >
                Đăng xuất
              </button>
            ))}
        </div>
      </header>
      <main className="admin-main">
        <div className="admin-page-head">
          <div>
            <h1>Quản lý Inspire</h1>
            <p>
              {hasPerm("reports:view")
                ? "Điều phối lịch 9 phòng, đơn đặt, báo cáo doanh thu và vận hành."
                : "Điều phối lịch 9 phòng, đơn đặt và trạng thái dọn phòng."}
            </p>
          </div>
          {ready && (
            <div className="admin-head-actions">
              <button
                type="button"
                className="secondary"
                disabled={uploading || saving || authSubmitting}
                onClick={() => load()}
              >
                Làm mới
              </button>
              {hasPerm("orders:create_manual") && (
                <button
                  type="button"
                  className="primary"
                  disabled={uploading || saving || authSubmitting}
                  onClick={() => {
                    if (!showManualForm) {
                      openManualBookingFor({ date: timelineDate });
                    } else {
                      setShowManualForm(false);
                    }
                  }}
                >
                  {showManualForm ? "Đóng form tạo đơn" : "+ Tạo đơn đa kênh"}
                </button>
              )}
            </div>
          )}
        </div>

        {notice && (
          <p className="notice" role="status" aria-live="polite">
            {notice}
          </p>
        )}

        {ready &&
          hasPerm("orders:view_pii") &&
          (() => {
            const alertBookings = bookings.filter(
              (b) =>
                (b.status === "pending" ||
                  (b.status === "holding" &&
                    (!b.data.holdExpires || b.data.holdExpires > nowIsoRef))) &&
                !seenAlertIds.includes(b.id),
            );
            if (alertBookings.length === 0) return null;
            const pendingCount = alertBookings.filter((b) => b.status === "pending").length;
            const holdingCount = alertBookings.filter((b) => b.status === "holding").length;
            const latest = alertBookings[0];
            return (
              <div className="admin-alert-bar" role="status" aria-live="polite">
                <div>
                  <strong>
                    🔔 Có {alertBookings.length} đơn đặt phòng mới cần chú ý
                  </strong>
                  <p className="fine" style={{ margin: "2px 0 0" }}>
                    {pendingCount > 0 ? `${pendingCount} đơn chờ đối soát / xác nhận` : ""}
                    {pendingCount > 0 && holdingCount > 0 ? " · " : ""}
                    {holdingCount > 0 ? `${holdingCount} đơn đang giữ phòng 20p` : ""}
                    {latest ? ` — Mới nhất: ${latest.data.roomName} (${latest.id})` : ""}
                  </p>
                </div>
                <div className="admin-alert-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setTab("orders");
                      setStatus(pendingCount > 0 ? "pending" : "holding");
                    }}
                  >
                    Xem đơn ngay
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setSeenAlertIds((prev) => [
                        ...new Set([...prev, ...alertBookings.map((b) => b.id)]),
                      ])
                    }
                  >
                    Đã xem
                  </button>
                </div>
              </div>
            );
          })()}

        {loading && !ready ? (
          <p>Đang tải…</p>
        ) : !ready ? (
          <section className="admin-box admin-login-box">
            <h2>Đăng nhập vận hành</h2>
            <p>
              Sử dụng tài khoản nội bộ Inspire Homestay (Chủ homestay, Lễ tân hoặc Nhân viên).
            </p>
            {claimable ? (
              <button
                type="button"
                className="primary"
                disabled={saving}
                onClick={() => update({ action: "claim" })}
              >
                Thiết lập quyền quản lý
              </button>
            ) : (
              <>
                <form className="admin-login-form" onSubmit={handleLogin}>
                  <label>
                    Tên đăng nhập
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="Nhập tên đăng nhập"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    Mật khẩu
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="primary" disabled={authSubmitting}>
                    {authSubmitting ? "Đang đăng nhập…" : "Đăng nhập"}
                  </button>
                </form>
                <div className="admin-sso-fallback">
                  <small>Hoặc xác thực qua cổng nền tảng (nếu được cấu hình):</small>
                  <a className="secondary" target="_top" href="/signin-with-chatgpt?return_to=%2Fadmin">
                    Đăng nhập cổng nền tảng
                  </a>
                </div>
              </>
            )}
          </section>
        ) : (
          <>
            {showManualForm && hasPerm("orders:create_manual") && (
              <section className="admin-box manual-booking-panel" aria-label="Tạo đơn đặt phòng đa kênh">
                <div className="section-head">
                  <div>
                    <h2>Tạo đơn đặt phòng đa kênh</h2>
                    <p>
                      Dùng chung kiểm tra trùng lịch nguyên tử và đệm dọn phòng{" "}
                      {TURNOVER_BUFFER_MINUTES} phút với website khách hàng.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setShowManualForm(false)}
                  >
                    Đóng
                  </button>
                </div>

                <form onSubmit={handleCreateManualBooking} className="manual-booking-form">
                  <div className="form-grid manual-grid-4">
                    <label>
                      Nguồn kênh đặt
                      <select
                        value={manualChannel}
                        onChange={(e) => setManualChannel(e.target.value as BookingChannel)}
                      >
                        {BOOKING_CHANNELS.map((ch) => (
                          <option key={ch} value={ch}>
                            {BOOKING_CHANNEL_LABELS[ch]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Phòng (01 – 09)
                      <select
                        value={manualRoomId}
                        onChange={(e) => {
                          const nextRoom = Number(e.target.value);
                          setManualRoomId(nextRoom);
                          if (nextRoom === 9) {
                            setManualPlan("daynight");
                            setManualTime("14:00");
                          }
                        }}
                      >
                        {rooms.map((rm) => (
                          <option key={rm.id} value={rm.id} disabled={!rm.active}>
                            {rm.name} {!rm.active ? "(Tạm ẩn)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Combo lưu trú
                      <select
                        value={manualEffectivePlan}
                        onChange={(e) => {
                          const pId = e.target.value;
                          setManualPlan(pId);
                          if (pId === "daynight") setManualTime("14:00");
                          if (pId === "overnight") setManualTime("21:00");
                        }}
                      >
                        {plans
                          .filter((pl) => canBookPlan(manualRoomId, pl.id))
                          .map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.name} ({pl.desc})
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Trạng thái thanh toán
                      <select
                        value={manualInitialStatus}
                        onChange={(e) =>
                          setManualInitialStatus(e.target.value as "confirmed" | "pending")
                        }
                      >
                        <option value="confirmed">Đã xác nhận · Đã thu 100%</option>
                        <option value="pending">Chờ đối soát chuyển khoản</option>
                      </select>
                    </label>
                  </div>

                  <div className="form-grid manual-grid-4">
                    <label>
                      Ngày nhận phòng
                      <input
                        type="date"
                        required
                        value={manualDate}
                        onChange={(e) => setManualDate(e.target.value)}
                      />
                    </label>
                    <label>
                      Giờ nhận phòng
                      <input
                        type="time"
                        required
                        disabled={
                          manualEffectivePlan === "daynight" ||
                          manualEffectivePlan === "overnight"
                        }
                        value={
                          manualEffectivePlan === "daynight"
                            ? "14:00"
                            : manualEffectivePlan === "overnight"
                              ? "21:00"
                              : manualTime
                        }
                        onChange={(e) => setManualTime(e.target.value)}
                      />
                    </label>
                    <label>
                      Thêm giờ trả muộn ({money(EXTRA_HOUR_FEE)}/h)
                      <select
                        value={manualExtraHours}
                        onChange={(e) => setManualExtraHours(Number(e.target.value))}
                      >
                        {EXTRA_HOUR_OPTIONS.map((hr) => (
                          <option key={hr} value={hr}>
                            {hr === 0 ? "0 giờ" : `+${hr} giờ (+${money(hr * EXTRA_HOUR_FEE)})`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Số lượng khách
                      <input
                        type="number"
                        min={1}
                        max={20}
                        required
                        value={manualGuests}
                        onChange={(e) => setManualGuests(Math.max(1, Number(e.target.value) || 1))}
                      />
                    </label>
                  </div>

                  <div className="form-grid">
                    <label>
                      Họ tên khách hàng
                      <input
                        required
                        maxLength={100}
                        placeholder="Nguyễn Văn B"
                        value={manualName}
                        onChange={(e) => setManualName(e.target.value)}
                      />
                    </label>
                    <label>
                      Số điện thoại
                      <input
                        required
                        maxLength={50}
                        placeholder="0901234567"
                        value={manualPhone}
                        onChange={(e) => setManualPhone(e.target.value)}
                      />
                    </label>
                  </div>

                  {eligibleCredits.length > 0 && (
                    <label>
                      Cấn trừ mã bảo lưu còn hạn ({CANCEL_CREDIT_DAYS} ngày)
                      <select
                        value={manualRedeemCreditId}
                        onChange={(e) => setManualRedeemCreditId(e.target.value)}
                      >
                        <option value="">-- Không áp dụng bảo lưu --</option>
                        {eligibleCredits.map((cr) => (
                          <option key={cr.id} value={cr.id}>
                            {cr.data.creditCode ?? cr.id} · {cr.data.name} ({cr.data.phone}) · Bảo
                            lưu {money(cr.data.creditAmount ?? cr.data.total)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {manualEffectivePlan === "daynight" && (
                    <div className="breakfast-panel">
                      <div className="breakfast-head">
                        <b>Ăn sáng kèm combo ngày đêm</b>
                        <span>{money(breakfastPrice)} / phần</span>
                      </div>
                      <div className="breakfast-items">
                        {breakfastMenu.map((item) => (
                          <label key={item.id}>
                            {item.name}
                            <input
                              type="number"
                              min={0}
                              max={20}
                              value={manualBreakfast[item.id] ?? 0}
                              onChange={(e) =>
                                setManualBreakfast((prev) => ({
                                  ...prev,
                                  [item.id]: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={manualBbq}
                      onChange={(e) => setManualBbq(e.target.checked)}
                    />
                    Khách quan tâm đặt tiệc BBQ (báo giá riêng qua Sales {SALES_PHONE_LABEL})
                  </label>

                  <label>
                    Ghi chú vận hành (check-in sớm linh hoạt, yêu cầu đặc biệt…)
                    <textarea
                      maxLength={1200}
                      placeholder="Ví dụ: Khách xin check-in sớm 13:30 nếu phòng đã dọn xong…"
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                    />
                  </label>

                  <div
                    className={`manual-preview-bar ${manualHasConflict ? "has-conflict" : ""}`}
                  >
                    <div>
                      <strong>
                        {manualRoomObj.name} ·{" "}
                        {manualBasePeriod && manualFinalEnd
                          ? `${dateLabel(manualBasePeriod.start)} – ${dateLabel(manualFinalEnd)}`
                          : "Chọn ngày giờ hợp lệ"}
                      </strong>
                      {manualBufferedEnd && TURNOVER_BUFFER_MINUTES > 0 && (
                        <small>
                          Khóa dọn phòng {TURNOVER_BUFFER_MINUTES}p đến:{" "}
                          {dateLabel(manualBufferedEnd)}
                        </small>
                      )}
                      {manualHasConflict && (
                        <p className="conflict-hint">
                          Khung giờ này đang xung đột với lịch đặt hiện có (kể cả{" "}
                          {TURNOVER_BUFFER_MINUTES}p dọn phòng) hoặc lịch khóa phòng.
                        </p>
                      )}
                    </div>
                    <div className="manual-preview-total">
                      <span>Tổng thanh toán: {money(manualGrandTotal)}</span>
                      <button
                        type="submit"
                        className="primary"
                        disabled={saving || !manualBasePeriod || manualHasConflict}
                      >
                        {saving ? "Đang tạo đơn…" : "Lưu đơn đặt phòng"}
                      </button>
                    </div>
                  </div>
                </form>
              </section>
            )}

            <div className="admin-tabs">
              {availableTabs.map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  className={activeTab === k ? "active" : ""}
                  disabled={uploading || saving}
                  onClick={() => {
                    setTab(k);
                    setNotice("");
                    if (k === "reports") {
                      void loadReport(reportFrom, reportTo);
                    }
                  }}
                >
                  {v}
                </button>
              ))}
            </div>

            {activeTab === "timeline" && hasPerm("schedule:view") && (
              <>
                <section className="admin-box">
                  <div className="section-head timeline-head">
                    <div>
                      <h2>Timeline 9 phòng theo giờ</h2>
                      <p>
                        Hiển thị lưu trú thực tế, khóa dọn phòng {TURNOVER_BUFFER_MINUTES} phút
                        giữa hai lượt khách và lịch khóa thủ công trong ngày.
                      </p>
                    </div>
                    <div className="timeline-date-nav">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setTimelineDate((d) => shiftDateIso(d, -1))}
                      >
                        ◀ Hôm trước
                      </button>
                      <input
                        type="date"
                        aria-label="Chọn ngày xem timeline"
                        value={timelineDate}
                        onChange={(e) => {
                          if (e.target.value) setTimelineDate(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setTimelineDate((d) => shiftDateIso(d, 1))}
                      >
                        Hôm sau ▶
                      </button>
                      {timelineDate !== todayVnDate && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setTimelineDate(todayVnDate)}
                        >
                          Hôm nay
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="timeline-legend" aria-label="Chú giải màu sắc lịch phòng">
                    <span>
                      <i className="lg-swatch lg-confirmed" /> Đã xác nhận
                    </span>
                    <span>
                      <i className="lg-swatch lg-pending" /> Chờ đối soát
                    </span>
                    <span>
                      <i className="lg-swatch lg-holding" /> Đang giữ 20p
                    </span>
                    <span>
                      <i className="lg-swatch lg-buffer" /> Đệm dọn {TURNOVER_BUFFER_MINUTES}p
                    </span>
                    <span>
                      <i className="lg-swatch lg-block" /> Lịch khóa
                    </span>
                  </div>

                  <div className="timeline-scroll">
                    <div className="timeline-grid">
                      <div className="timeline-header-row">
                        <div className="timeline-room-col timeline-corner">Phòng · Vệ sinh</div>
                        <div className="timeline-hours-head">
                          {HOURS_24.map((hr) => (
                            <span key={hr}>{String(hr).padStart(2, "0")}h</span>
                          ))}
                        </div>
                      </div>

                      {rooms.map((rm) => {
                        const cleanSt = rm.cleanStatus ?? "clean";
                        const roomBookings = activeRoomBookings.filter((b) => b.room === rm.id);
                        const roomBlocks = blocks.filter((blk) => blk.room === rm.id);

                        return (
                          <div className="timeline-row" key={rm.id}>
                            <div className="timeline-room-col">
                              <div className="timeline-room-title">
                                <strong>{rm.name}</strong>
                                {hasPerm("orders:create_manual") && rm.active && (
                                  <button
                                    type="button"
                                    className="tl-quick-add"
                                    onClick={() =>
                                      openManualBookingFor({
                                        roomId: rm.id,
                                        date: timelineDate,
                                      })
                                    }
                                  >
                                    + Đơn
                                  </button>
                                )}
                              </div>
                              <small className={`tl-clean-tag clean-${cleanSt}`}>
                                {ROOM_CLEAN_LABELS[cleanSt]}
                              </small>
                            </div>

                            <div className="timeline-track">
                              {nowLinePct !== null && (
                                <div
                                  className="timeline-now-line"
                                  style={{ left: `${nowLinePct}%` }}
                                  title={`Giờ hiện tại: ${vnNowStr.slice(11, 16)}`}
                                />
                              )}

                              {roomBlocks.map((blk) => {
                                const sMs = Date.parse(blk.start + "Z");
                                const eMs = Date.parse(blk.end + "Z");
                                const pos = clampSegmentPercent(sMs, eMs, dayStartMs, dayEndMs);
                                if (!pos) return null;
                                const label =
                                  hasPerm("orders:view_pii") && blk.note
                                    ? `Khóa: ${blk.note}`
                                    : `Khóa lịch (${blk.start.slice(11, 16)}–${blk.end.slice(11, 16)})`;
                                return (
                                  <div
                                    key={blk.id}
                                    className="tl-seg tl-block"
                                    style={{
                                      left: `${pos.leftPct}%`,
                                      width: `${pos.widthPct}%`,
                                    }}
                                    title={`${rm.name} · ${dateLabel(blk.start)} – ${dateLabel(blk.end)}${blk.note && hasPerm("orders:view_pii") ? ` · ${blk.note}` : ""}`}
                                  >
                                    <span>{label}</span>
                                  </div>
                                );
                              })}

                              {roomBookings.map((b) => {
                                const sMs = Date.parse(b.start + "Z");
                                const eMs = Date.parse(b.end + "Z");
                                const bufEndStr = effectiveBookingEnd(
                                  b.end,
                                  TURNOVER_BUFFER_MINUTES,
                                );
                                const bufEndMs = Date.parse(bufEndStr + "Z");
                                const stayPos = clampSegmentPercent(
                                  sMs,
                                  eMs,
                                  dayStartMs,
                                  dayEndMs,
                                );
                                const bufPos =
                                  TURNOVER_BUFFER_MINUTES > 0
                                    ? clampSegmentPercent(eMs, bufEndMs, dayStartMs, dayEndMs)
                                    : null;
                                const ch: BookingChannel = b.data.source ?? "website";
                                const canInspect = hasPerm("orders:view_pii");
                                const segTitle = canInspect
                                  ? `${b.id} · ${BOOKING_CHANNEL_LABELS[ch]} · ${b.data.name || labels[b.status]} · ${dateLabel(b.start)} – ${dateLabel(b.end)}`
                                  : `${rm.name} · ${labels[b.status]} · ${dateLabel(b.start)} – ${dateLabel(b.end)}`;
                                const segText = canInspect
                                  ? `${BOOKING_CHANNEL_LABELS[ch]} · ${b.data.name || b.id} (${b.start.slice(11, 16)}–${b.end.slice(11, 16)})`
                                  : `${labels[b.status]} (${b.start.slice(11, 16)}–${b.end.slice(11, 16)})`;

                                return (
                                  <div key={b.id}>
                                    {stayPos &&
                                      (canInspect ? (
                                        <button
                                          type="button"
                                          className={`tl-seg tl-${b.status} ${selectedBookingId === b.id ? "is-selected" : ""}`}
                                          style={{
                                            left: `${stayPos.leftPct}%`,
                                            width: `${stayPos.widthPct}%`,
                                          }}
                                          title={segTitle}
                                          onClick={() =>
                                            setSelectedBookingId((cur) =>
                                              cur === b.id ? null : b.id,
                                            )
                                          }
                                        >
                                          <span>{segText}</span>
                                        </button>
                                      ) : (
                                        <div
                                          className={`tl-seg tl-${b.status}`}
                                          style={{
                                            left: `${stayPos.leftPct}%`,
                                            width: `${stayPos.widthPct}%`,
                                          }}
                                          title={segTitle}
                                        >
                                          <span>{segText}</span>
                                        </div>
                                      ))}
                                    {bufPos && (
                                      <div
                                        className="tl-seg tl-buffer"
                                        style={{
                                          left: `${bufPos.leftPct}%`,
                                          width: `${bufPos.widthPct}%`,
                                        }}
                                        title={`Đệm dọn phòng ${TURNOVER_BUFFER_MINUTES} phút (${b.end.slice(11, 16)} – ${bufEndStr.slice(11, 16)})`}
                                      >
                                        <span>Dọn {TURNOVER_BUFFER_MINUTES}p</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {selectedBooking && hasPerm("orders:view_pii") && (
                  <section className="admin-box timeline-inspector">
                    <div className="section-head">
                      <div>
                        <h2>
                          Chi tiết đơn {selectedBooking.id} · {selectedBooking.data.roomName}
                        </h2>
                        <p>
                          Kênh:{" "}
                          <b>
                            {BOOKING_CHANNEL_LABELS[selectedBooking.data.source ?? "website"]}
                          </b>{" "}
                          · Trạng thái: <b>{labels[selectedBooking.status]}</b>
                        </p>
                      </div>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setSelectedBookingId(null)}
                      >
                        Đóng chi tiết
                      </button>
                    </div>
                    <p>
                      <strong>{selectedBooking.data.name}</strong> ·{" "}
                      <a href={"tel:" + selectedBooking.data.phone}>
                        {selectedBooking.data.phone}
                      </a>{" "}
                      · {selectedBooking.data.guests} khách
                    </p>
                    <p>
                      Lưu trú: {dateLabel(selectedBooking.start)} –{" "}
                      {dateLabel(selectedBooking.end)} ({selectedBooking.data.plan})
                    </p>
                    <p>
                      Tổng tiền: <b>{money(selectedBooking.data.total)}</b>
                      {(selectedBooking.data.extraHours ?? 0) > 0 && (
                        <span>
                          {" "}
                          (Gồm +{selectedBooking.data.extraHours}h phụ thu:{" "}
                          {money(selectedBooking.data.surchargeAmount)})
                        </span>
                      )}
                    </p>
                    {selectedBooking.data.note && <p>Ghi chú: {selectedBooking.data.note}</p>}
                    {renderSurchargeAndCreditControls(selectedBooking)}
                  </section>
                )}
              </>
            )}

            {activeTab === "orders" && hasPerm("orders:view_pii") && (
              <>
                <div className="stats stats-5">
                  {["holding", "pending", "confirmed", "credit_reserved", "cancelled"].map((s) => (
                    <button key={s} type="button" onClick={() => setStatus(s)}>
                      <small>{labels[s]}</small>
                      <strong>{bookings.filter((b) => b.status === s).length}</strong>
                    </button>
                  ))}
                </div>
                <section className="admin-box">
                  <div className="section-head">
                    <h2>Danh sách yêu cầu</h2>
                    <label className="sr-filter-label">
                      Lọc trạng thái
                      <select value={status} onChange={(e) => setStatus(e.target.value)}>
                        <option value="all">Tất cả</option>
                        {Object.entries(labels).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {filtered.length === 0 ? (
                    <p className="empty">Chưa có yêu cầu đặt.</p>
                  ) : (
                    <div className="order-list">
                      {filtered.map((b) => {
                        const incompleteCancelled =
                          b.status === "cancelled" && !!b.data.isIncompleteHold;
                        const ch: BookingChannel = b.data.source ?? "website";
                        const redeemedLocked =
                          b.status === "credit_reserved" && !!b.data.creditUsedByBookingId;
                        return (
                          <article className="order" key={b.id}>
                            <div>
                              <div className="order-title-row">
                                <h3>
                                  {b.data.roomName} · {b.data.plan}
                                </h3>
                                <span className={`channel-pill ch-${ch}`}>
                                  {BOOKING_CHANNEL_LABELS[ch]}
                                </span>
                                {b.data.stayStatus && b.data.stayStatus !== "not_arrived" && (
                                  <span className="stay-pill">
                                    {STAY_STATUS_LABELS[b.data.stayStatus]}
                                  </span>
                                )}
                              </div>
                              <small>
                                {b.id} ·{" "}
                                {incompleteCancelled
                                  ? "Đã hủy giữ phòng — Chưa hoàn tất đặt phòng"
                                  : (labels[b.status] ?? b.status)}
                              </small>
                              <p>
                                <strong>{b.data.name}</strong> ·{" "}
                                <a href={"tel:" + b.data.phone}>{b.data.phone}</a> ·{" "}
                                {b.data.guests} khách
                              </p>
                              <p>
                                {dateLabel(b.start)}
                                {b.room ? " – " + dateLabel(b.end) : ""}
                              </p>
                              <p>Giá phòng: {b.room ? money(b.data.price) : "Không áp dụng"}</p>
                              {(b.data.extraHours ?? 0) > 0 && (
                                <p>
                                  Phụ thu thêm giờ: +{b.data.extraHours} giờ ×{" "}
                                  {money(b.data.extraHourFee ?? EXTRA_HOUR_FEE)} ={" "}
                                  <b>{money(b.data.surchargeAmount)}</b>
                                </p>
                              )}
                              {b.data.creditAppliedCode && (
                                <p className="fine">
                                  Đã cấn trừ mã bảo lưu <b>{b.data.creditAppliedCode}</b>:{" "}
                                  {money(b.data.creditAppliedAmount)}
                                </p>
                              )}
                              {b.data.total != null && (
                                <p>
                                  Tổng tiền: <b>{money(b.data.total)}</b>
                                </p>
                              )}
                              {incompleteCancelled && (
                                <p className="fine">
                                  Phiên này đã được khách hủy trước khi gửi hồ sơ.
                                </p>
                              )}
                              {b.status === "holding" && b.data.holdExpires && (
                                <p className="checkout-hold">
                                  Đang chờ khách gửi tài liệu. Hết hạn:{" "}
                                  {new Date(b.data.holdExpires).toLocaleString("vi-VN", {
                                    timeZone: "Asia/Ho_Chi_Minh",
                                  })}
                                </p>
                              )}
                              {b.data.hasDocuments && hasPerm("docs:view") && (
                                <>
                                  <p className="notice">
                                    Đã nhận tài liệu, cần kiểm tra giao dịch ngân hàng trước khi
                                    xác nhận.
                                  </p>
                                  <div className="doc-links">
                                    <a
                                      className="secondary"
                                      target="_blank"
                                      rel="noreferrer"
                                      href={
                                        "/api/booking-document?id=" +
                                        encodeURIComponent(b.id) +
                                        "&kind=cccd"
                                      }
                                    >
                                      Xem ảnh CCCD
                                    </a>
                                    <a
                                      className="secondary"
                                      target="_blank"
                                      rel="noreferrer"
                                      href={
                                        "/api/booking-document?id=" +
                                        encodeURIComponent(b.id) +
                                        "&kind=receipt"
                                      }
                                    >
                                      Xem biên lai
                                    </a>
                                    {hasPerm("docs:delete") && (
                                      <button
                                        type="button"
                                        className="secondary"
                                        disabled={saving}
                                        onClick={() => {
                                          if (
                                            window.confirm(
                                              "Xóa vĩnh viễn ảnh CCCD và biên lai của yêu cầu này?",
                                            )
                                          ) {
                                            update({ action: "deleteDocs", id: b.id });
                                          }
                                        }}
                                      >
                                        Xóa tài liệu
                                      </button>
                                    )}
                                  </div>
                                </>
                              )}
                              {b.data.extras.map((s: BookingExtra) => (
                                <p key={s.id}>
                                  {s.name} × {s.quantity} · {money(s.price)}
                                </p>
                              ))}
                              {b.data.note && <p>Ghi chú: {b.data.note}</p>}

                              {renderSurchargeAndCreditControls(b)}
                            </div>
                            <div>
                              <label>
                                Trạng thái đơn
                                <select
                                  value={b.status}
                                  disabled={
                                    saving ||
                                    !hasPerm("orders:update_status") ||
                                    b.status === "holding" ||
                                    incompleteCancelled ||
                                    redeemedLocked
                                  }
                                  onChange={(e) => {
                                    const nextSt = e.target.value;
                                    if (nextSt === "credit_reserved") {
                                      update({ action: "cancelWithCredit", id: b.id });
                                    } else {
                                      update({ action: "status", id: b.id, status: nextSt });
                                    }
                                  }}
                                >
                                  {incompleteCancelled ? (
                                    <option value="cancelled">
                                      Đã hủy giữ phòng — Chưa hoàn tất đặt phòng
                                    </option>
                                  ) : (
                                    Object.entries(labels)
                                      .filter(([k]) => k !== "holding" || b.status === "holding")
                                      .map(([k, v]) => (
                                        <option key={k} value={k}>
                                          {v}
                                        </option>
                                      ))
                                  )}
                                </select>
                              </label>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}

            {activeTab === "cleaning" && hasPerm("rooms:clean") && (
              <>
                <div className="stats">
                  {ROOM_CLEAN_STATUSES.map((cs) => (
                    <div className="stat-card" key={cs}>
                      <small>{ROOM_CLEAN_LABELS[cs]}</small>
                      <strong>
                        {rooms.filter((rm) => (rm.cleanStatus ?? "clean") === cs).length}
                      </strong>
                    </div>
                  ))}
                </div>
                <section className="admin-box">
                  <div className="section-head">
                    <div>
                      <h2>Trạng thái dọn phòng</h2>
                      <p>
                        Theo dõi vệ sinh và sẵn sàng đón khách của 9 phòng (đệm dọn{" "}
                        {TURNOVER_BUFFER_MINUTES} phút giữa 2 lượt khách).
                      </p>
                    </div>
                  </div>
                  <div className="clean-grid">
                    {rooms.map((rm) => {
                      const currentClean = rm.cleanStatus ?? "clean";
                      const roomUpcoming = activeRoomBookings
                        .filter((b) => b.room === rm.id)
                        .slice(0, 3);
                      return (
                        <article className="clean-card" key={rm.id}>
                          <div className="clean-card-head">
                            <div>
                              <h3>{rm.name}</h3>
                              <small>{rm.active ? "Đang mở bán" : "Đang tạm ẩn"}</small>
                            </div>
                            <span className={`clean-badge clean-${currentClean}`}>
                              {ROOM_CLEAN_LABELS[currentClean]}
                            </span>
                          </div>
                          {rm.cleanUpdatedAt && (
                            <p className="fine">
                              Cập nhật:{" "}
                              {new Date(rm.cleanUpdatedAt).toLocaleString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                              })}
                            </p>
                          )}
                          <div className="clean-schedule">
                            <small>Lịch lưu trú đang hoạt động:</small>
                            {roomUpcoming.length === 0 ? (
                              <p className="fine">Chưa có lịch đặt đang giữ/xác nhận.</p>
                            ) : (
                              roomUpcoming.map((b) => (
                                <p key={b.id} className="clean-slot">
                                  {dateLabel(b.start)} – {dateLabel(b.end)} ·{" "}
                                  <span>{labels[b.status] ?? b.status}</span>
                                </p>
                              ))
                            )}
                          </div>
                          <div className="clean-actions">
                            {ROOM_CLEAN_STATUSES.map((cs) => (
                              <button
                                key={cs}
                                type="button"
                                className={currentClean === cs ? "primary" : "secondary"}
                                disabled={saving || currentClean === cs}
                                onClick={() =>
                                  update({
                                    action: "cleanRoom",
                                    roomId: rm.id,
                                    cleanStatus: cs,
                                  })
                                }
                              >
                                {ROOM_CLEAN_LABELS[cs]}
                              </button>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </>
            )}

            {activeTab === "blocks" && hasPerm("blocks:manage") && (
              <section className="admin-box">
                <div className="section-head">
                  <div>
                    <h2>Lịch khóa phòng</h2>
                    <p>
                      Quản lý các phòng khách đã đặt bên ngoài website hoặc tạm đóng. Khung giờ
                      tính theo Việt Nam.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    disabled={saving}
                    onClick={() => {
                      const start = vietnamNow();
                      const end = new Date(Date.parse(start + "Z") + 3600000)
                        .toISOString()
                        .slice(0, 16);
                      setBlocks((bs) => [
                        ...bs,
                        { id: crypto.randomUUID(), room: 1, start, end, note: "" },
                      ]);
                    }}
                  >
                    Thêm lịch khóa
                  </button>
                </div>
                <div className="block-list">
                  {blocks.map((b, i) => (
                    <div className="block-row" key={b.id}>
                      <label>
                        Phòng
                        <select
                          value={b.room}
                          onChange={(e) =>
                            setBlocks((bs) =>
                              bs.map((v, j) => (j === i ? { ...v, room: Number(e.target.value) } : v)),
                            )
                          }
                        >
                          {rooms.map((rm) => (
                            <option key={rm.id} value={rm.id}>
                              {rm.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Từ
                        <input
                          type="datetime-local"
                          value={b.start}
                          onChange={(e) =>
                            setBlocks((bs) =>
                              bs.map((v, j) => (j === i ? { ...v, start: e.target.value } : v)),
                            )
                          }
                        />
                      </label>
                      <label>
                        Đến
                        <input
                          type="datetime-local"
                          value={b.end}
                          onChange={(e) =>
                            setBlocks((bs) =>
                              bs.map((v, j) => (j === i ? { ...v, end: e.target.value } : v)),
                            )
                          }
                        />
                      </label>
                      <label>
                        Ghi chú
                        <input
                          value={b.note}
                          onChange={(e) =>
                            setBlocks((bs) =>
                              bs.map((v, j) => (j === i ? { ...v, note: e.target.value } : v)),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="secondary"
                        disabled={saving}
                        onClick={() => setBlocks((bs) => bs.filter((_, j) => i !== j))}
                      >
                        Bỏ khóa
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="primary"
                  style={{ marginTop: 16 }}
                  disabled={saving}
                  onClick={() => update({ action: "blocks", blocks })}
                >
                  Lưu lịch khóa phòng
                </button>
              </section>
            )}

            {activeTab === "rooms" && hasPerm("rooms:manage") && (
              <div className="admin-layout">
                <aside className="admin-box room-nav">
                  {rooms.map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      className={active === x.id ? "active" : ""}
                      disabled={uploading || saving}
                      onClick={() => {
                        setActive(x.id);
                        setNotice("");
                      }}
                    >
                      {x.name}
                      <small>{x.active ? "Đang mở" : "Tạm ẩn"}</small>
                    </button>
                  ))}
                </aside>
                <section className="admin-box">
                  <div className="section-head">
                    <h2>Chỉnh sửa {r.name}</h2>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={r.active}
                        onChange={(e) => patch({ active: e.target.checked })}
                      />{" "}
                      Mở đặt phòng
                    </label>
                  </div>
                  <div className="form-grid">
                    <label>
                      Tên phòng
                      <input value={r.name} onChange={(e) => patch({ name: e.target.value })} />
                    </label>
                    <label>
                      Diện tích
                      <input value="50 m²" disabled />
                    </label>
                    <label>
                      Số giường
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={r.beds ?? ""}
                        onChange={(e) =>
                          patch({ beds: e.target.value ? Number(e.target.value) : null })
                        }
                      />
                    </label>
                    <label>
                      Kích thước giường
                      <input
                        value={r.bedSize ?? defaultBedSize}
                        onChange={(e) => patch({ bedSize: e.target.value })}
                        maxLength={40}
                      />
                    </label>
                    <label>
                      Nhà vệ sinh
                      <input disabled value={r.bathroom} />
                    </label>
                  </div>
                  <label>
                    Mô tả phòng
                    <textarea
                      value={r.description}
                      onChange={(e) => patch({ description: e.target.value })}
                    />
                  </label>
                  <div className="gallery-admin-head">
                    <h3>Ảnh phòng</h3>
                    <span className="fine">
                      {photos.length}/{maxRoomPhotos} ảnh
                    </span>
                  </div>
                  <p className="fine">
                    Chọn nhiều ảnh cùng lúc. Ảnh đầu tiên là ảnh đại diện của phòng.
                  </p>
                  <div className="photo-grid">
                    {photos.map((photo, i) => (
                      <div className="photo-tile" key={photo}>
                        <img
                          src={photo}
                          alt={"Ảnh " + (i + 1) + " của " + r.name}
                          loading="lazy"
                          decoding="async"
                        />
                        {i === 0 && <span className="cover-badge">Ảnh đại diện</span>}
                        <div className="photo-actions">
                          {i !== 0 && (
                            <button
                              type="button"
                              className="secondary"
                              disabled={uploading || saving}
                              onClick={() =>
                                patch({
                                  photo: "",
                                  photos: [photo, ...photos.filter((_, j) => j !== i)],
                                })
                              }
                            >
                              Đặt làm đại diện
                            </button>
                          )}
                          <button
                            type="button"
                            className="secondary"
                            disabled={uploading || saving}
                            onClick={() =>
                              patch({ photo: "", photos: photos.filter((_, j) => j !== i) })
                            }
                          >
                            Xóa
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <label className="photo-upload">
                    {uploading
                      ? "Đang tải ảnh…"
                      : photos.length === maxRoomPhotos
                        ? "Đã đạt giới hạn ảnh"
                        : "Thêm ảnh phòng"}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploading || saving || photos.length >= maxRoomPhotos}
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        if (files.length) upload(files);
                      }}
                    />
                  </label>
                  <h3>Tiện ích riêng</h3>
                  <div className="check-grid">
                    {amenities.map((a) => (
                      <label key={a} className="check">
                        <input
                          type="checkbox"
                          checked={r.amenities.includes(a)}
                          onChange={(e) =>
                            patch({
                              amenities: e.target.checked
                                ? [...r.amenities, a]
                                : r.amenities.filter((x) => x !== a),
                            })
                          }
                        />
                        {a}
                      </label>
                    ))}
                  </div>
                  <p className="fine">Hồ bơi chung · Máy giặt và máy sấy có phí riêng.</p>
                  <h3>Giá combo (VNĐ)</h3>
                  {r.id === 9 && (
                    <p className="fine">Phòng 09 chỉ nhận combo ngày đêm (14:00–11:00 hôm sau).</p>
                  )}
                  <div className="form-grid">
                    {plans
                      .filter((p) => canBookPlan(r.id, p.id))
                      .map((p) => (
                        <label key={p.id}>
                          {p.name}
                          <small>{p.desc}</small>
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            placeholder="Chưa cập nhật"
                            value={r.prices[p.id] ?? ""}
                            onChange={(e) =>
                              patch({
                                prices: {
                                  ...r.prices,
                                  [p.id]: e.target.value === "" ? null : Number(e.target.value),
                                },
                              })
                            }
                          />
                        </label>
                      ))}
                  </div>
                  <button
                    type="button"
                    className="primary"
                    disabled={saving || uploading}
                    onClick={() =>
                      update({ action: "room", room: { ...r, photo: "", photos: roomPhotos(r) } })
                    }
                  >
                    Lưu phòng
                  </button>
                </section>
              </div>
            )}

            {activeTab === "services" && hasPerm("services:manage") && (
              <section className="admin-box">
                <h2>BBQ & dịch vụ bổ sung</h2>
                <p>Để trống giá nếu cần báo giá riêng. Giá được áp dụng trên yêu cầu mới.</p>
                {services.map((s) => (
                  <div className="service-editor" key={s.id}>
                    <label>
                      Tên dịch vụ
                      <input
                        value={s.name}
                        onChange={(e) =>
                          setServices((x) =>
                            x.map((y) => (y.id === s.id ? { ...y, name: e.target.value } : y)),
                          )
                        }
                      />
                    </label>
                    <label>
                      Đơn vị
                      <input
                        value={s.unit}
                        onChange={(e) =>
                          setServices((x) =>
                            x.map((y) => (y.id === s.id ? { ...y, unit: e.target.value } : y)),
                          )
                        }
                      />
                    </label>
                    <label>
                      Giá (VNĐ)
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={s.price ?? ""}
                        placeholder="Liên hệ"
                        onChange={(e) =>
                          setServices((x) =>
                            x.map((y) =>
                              y.id === s.id
                                ? { ...y, price: e.target.value === "" ? null : Number(e.target.value) }
                                : y,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={s.active}
                        onChange={(e) =>
                          setServices((x) =>
                            x.map((y) => (y.id === s.id ? { ...y, active: e.target.checked } : y)),
                          )
                        }
                      />{" "}
                      Hiển thị
                    </label>
                  </div>
                ))}
                <button
                  type="button"
                  className="primary"
                  disabled={saving}
                  onClick={() => update({ action: "services", services })}
                >
                  Lưu dịch vụ
                </button>
              </section>
            )}

            {activeTab === "users" && hasPerm("users:manage") && (
              <>
                <section className="admin-box">
                  <h2>Tạo tài khoản nhân sự</h2>
                  <p>
                    Cấp tài khoản đăng nhập riêng theo vai trò: Chủ homestay (toàn quyền & báo cáo),
                    Lễ tân (lịch phòng, tạo đơn đa kênh, phụ thu, bảo lưu & đối soát CCCD/biên lai),
                    Nhân viên (xem lịch phòng trống & cập nhật dọn phòng, không xem SĐT/CCCD khách).
                  </p>
                  <form className="user-create-form" onSubmit={handleCreateUser}>
                    <div className="form-grid">
                      <label>
                        Họ tên
                        <input
                          required
                          maxLength={80}
                          placeholder="Nguyễn Văn A"
                          value={newUserName}
                          onChange={(e) => setNewUserName(e.target.value)}
                        />
                      </label>
                      <label>
                        Tên đăng nhập
                        <input
                          type="text"
                          required
                          maxLength={120}
                          autoComplete="off"
                          placeholder="Nhập tên đăng nhập"
                          value={newUserEmail}
                          onChange={(e) => setNewUserEmail(e.target.value)}
                        />
                      </label>
                      <label>
                        Vai trò
                        <select
                          value={newUserRole}
                          onChange={(e) => setNewUserRole(e.target.value as StaffRole)}
                        >
                          {STAFF_ROLES.map((rl) => (
                            <option key={rl} value={rl}>
                              {STAFF_ROLE_LABELS[rl]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Mật khẩu khởi tạo (tối thiểu {PASSWORD_MIN_LENGTH} ký tự)
                        <input
                          type="password"
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          autoComplete="new-password"
                          placeholder="Tối thiểu 8 ký tự"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                        />
                      </label>
                    </div>
                    <button type="submit" className="primary" disabled={saving}>
                      Tạo tài khoản
                    </button>
                  </form>
                </section>

                <section className="admin-box">
                  <h2>Danh sách tài khoản ({users.length})</h2>
                  {users.length === 0 ? (
                    <p className="empty">
                      Chưa có tài khoản nội bộ trong D1. Bạn có thể tạo tài khoản đầu tiên ở biểu
                      mẫu trên hoặc qua script seed local.
                    </p>
                  ) : (
                    <div className="user-list">
                      {users.map((u) => {
                        const isSelf = actor?.id === u.id;
                        const pwVal = resetPasswords[u.id] ?? "";
                        return (
                          <article className="user-row" key={u.id}>
                            <div className="user-meta">
                              <h3>
                                {u.name}{" "}
                                <span
                                  className={`user-status-pill ${u.active ? "is-active" : "is-locked"}`}
                                >
                                  {u.active ? "Đang hoạt động" : "Đã khóa"}
                                </span>
                              </h3>
                              <small>
                                {u.email} · Tạo ngày{" "}
                                {new Date(u.createdAt).toLocaleDateString("vi-VN", {
                                  timeZone: "Asia/Ho_Chi_Minh",
                                })}
                                {isSelf ? " · (Đang đăng nhập)" : ""}
                              </small>
                            </div>
                            <div className="user-controls">
                              <label>
                                Vai trò
                                <select
                                  value={u.role}
                                  disabled={saving || isSelf}
                                  onChange={(e) =>
                                    update({
                                      action: "updateUser",
                                      userId: u.id,
                                      role: e.target.value as StaffRole,
                                    })
                                  }
                                >
                                  {STAFF_ROLES.map((rl) => (
                                    <option key={rl} value={rl}>
                                      {STAFF_ROLE_LABELS[rl]}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <div className="user-pw-reset">
                                <label>
                                  Đặt lại mật khẩu
                                  <input
                                    type="password"
                                    minLength={PASSWORD_MIN_LENGTH}
                                    autoComplete="new-password"
                                    placeholder="Mật khẩu mới ≥ 8 ký tự"
                                    value={pwVal}
                                    onChange={(e) =>
                                      setResetPasswords((prev) => ({
                                        ...prev,
                                        [u.id]: e.target.value,
                                      }))
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="secondary"
                                  disabled={saving || pwVal.length < PASSWORD_MIN_LENGTH}
                                  onClick={async () => {
                                    const ok = await update({
                                      action: "updateUser",
                                      userId: u.id,
                                      password: pwVal,
                                    });
                                    if (ok) {
                                      setResetPasswords((prev) => ({ ...prev, [u.id]: "" }));
                                    }
                                  }}
                                >
                                  Đổi mật khẩu
                                </button>
                              </div>
                              <button
                                type="button"
                                className="secondary"
                                disabled={saving || isSelf}
                                onClick={() =>
                                  update({
                                    action: "updateUser",
                                    userId: u.id,
                                    active: !u.active,
                                  })
                                }
                              >
                                {u.active ? "Khóa tài khoản" : "Mở khóa"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}

            {activeTab === "reports" && hasPerm("reports:view") && (
              <>
                <section className="admin-box">
                  <div className="section-head timeline-head">
                    <div>
                      <h2>Báo cáo doanh thu & công suất</h2>
                      <p>
                        Chỉ hiển thị cho tài khoản Chủ homestay. Tách rõ thực thu, phụ thu thêm
                        giờ ({money(EXTRA_HOUR_FEE)}/giờ), ăn sáng, bảo lưu {CANCEL_CREDIT_DAYS}{" "}
                        ngày, nguồn kênh và công suất 9 phòng.
                      </p>
                    </div>
                    <form
                      className="report-filter-bar"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void loadReport(reportFrom, reportTo);
                      }}
                    >
                      <label>
                        Từ ngày
                        <input
                          type="date"
                          required
                          value={reportFrom}
                          onChange={(e) => setReportFrom(e.target.value)}
                        />
                      </label>
                      <label>
                        Đến ngày
                        <input
                          type="date"
                          required
                          value={reportTo}
                          onChange={(e) => setReportTo(e.target.value)}
                        />
                      </label>
                      <button type="submit" className="primary" disabled={reportLoading}>
                        {reportLoading ? "Đang tính…" : "Xem báo cáo"}
                      </button>
                    </form>
                  </div>

                  <div className="report-presets">
                    <button
                      type="button"
                      className="secondary"
                      disabled={reportLoading}
                      onClick={() => {
                        setReportFrom(todayVnDate);
                        setReportTo(todayVnDate);
                        void loadReport(todayVnDate, todayVnDate);
                      }}
                    >
                      Hôm nay
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={reportLoading}
                      onClick={() => {
                        const f = shiftDateIso(todayVnDate, -6);
                        setReportFrom(f);
                        setReportTo(todayVnDate);
                        void loadReport(f, todayVnDate);
                      }}
                    >
                      7 ngày qua
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={reportLoading}
                      onClick={() => {
                        const f = todayVnDate.slice(0, 8) + "01";
                        setReportFrom(f);
                        setReportTo(todayVnDate);
                        void loadReport(f, todayVnDate);
                      }}
                    >
                      Tháng này
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={reportLoading}
                      onClick={() => {
                        const t = shiftDateIso(todayVnDate, 29);
                        setReportFrom(todayVnDate);
                        setReportTo(t);
                        void loadReport(todayVnDate, t);
                      }}
                    >
                      30 ngày tới
                    </button>
                  </div>

                  {reportError && <p className="alert">{reportError}</p>}
                  {reportLoading && !reportData && <p>Đang tổng hợp dữ liệu báo cáo…</p>}
                </section>

                {reportData && (
                  <>
                    <div className="report-kpi-grid">
                      <article className="report-kpi-card is-primary">
                        <small>Tổng doanh thu xác nhận ({reportData.revenue.confirmedCount} đơn)</small>
                        <strong>{money(reportData.revenue.grossConfirmedRevenue)}</strong>
                        <p className="fine">
                          Thực thu mới: <b>{money(reportData.revenue.netCashRevenue)}</b>
                          {reportData.revenue.creditAppliedTotal > 0 && (
                            <> · Cấn trừ bảo lưu: {money(reportData.revenue.creditAppliedTotal)}</>
                          )}
                        </p>
                      </article>

                      <article className="report-kpi-card">
                        <small>Tiền phòng gốc</small>
                        <strong>{money(reportData.revenue.roomRevenue)}</strong>
                        <p className="fine">
                          Ăn sáng: <b>{money(reportData.revenue.breakfastRevenue)}</b>
                        </p>
                      </article>

                      <article className="report-kpi-card">
                        <small>Phụ thu thêm giờ ({money(EXTRA_HOUR_FEE)}/h)</small>
                        <strong>{money(reportData.revenue.surchargeRevenue)}</strong>
                        <p className="fine">
                          Tổng thời lượng thêm: <b>{reportData.revenue.totalExtraHours} giờ</b>
                        </p>
                      </article>

                      <article className="report-kpi-card is-credit">
                        <small>
                          Đang bảo lưu {CANCEL_CREDIT_DAYS} ngày ({reportData.credits.activeCount}{" "}
                          đơn)
                        </small>
                        <strong>{money(reportData.credits.activeAmount)}</strong>
                        <p className="fine">
                          Đã cấn trừ: {money(reportData.credits.redeemedAmount)} (
                          {reportData.credits.redeemedCount}) · Hết hạn:{" "}
                          {money(reportData.credits.expiredAmount)} (
                          {reportData.credits.expiredCount})
                        </p>
                      </article>

                      <article className="report-kpi-card">
                        <small>Công suất 9 phòng ({reportData.range.days} ngày)</small>
                        <strong>{reportData.occupancy.overallOccupancyPct}%</strong>
                        <p className="fine">
                          {reportData.occupancy.totalOccupiedHours} /{" "}
                          {reportData.occupancy.totalAvailableHours} giờ có khách
                        </p>
                      </article>

                      <article className="report-kpi-card">
                        <small>Chờ đối soát / Đã hủy</small>
                        <strong>{money(reportData.revenue.pendingRevenue)}</strong>
                        <p className="fine">
                          {reportData.revenue.pendingCount} đơn chờ đối soát ·{" "}
                          {reportData.revenue.cancelledCount} đơn đã hủy
                        </p>
                      </article>
                    </div>

                    <div className="report-two-col">
                      <section className="admin-box">
                        <h2>Tỷ lệ theo nguồn kênh</h2>
                        <p>
                          Phân bổ doanh thu xác nhận và số đơn trong khoảng{" "}
                          <b>{reportData.range.from}</b> đến <b>{reportData.range.to}</b>.
                        </p>
                        <div className="report-channel-list">
                          {reportData.channels.map((ch) => (
                            <div className="report-channel-row" key={ch.channel}>
                              <div className="report-channel-head">
                                <span className={`channel-pill ch-${ch.channel}`}>{ch.label}</span>
                                <strong>
                                  {money(ch.revenue)} ({ch.sharePct}%)
                                </strong>
                              </div>
                              <div className="report-bar-track" aria-hidden="true">
                                <div
                                  className="report-bar-fill"
                                  style={{ width: `${Math.min(100, ch.sharePct)}%` }}
                                />
                              </div>
                              <small>
                                {ch.confirmedCount} xác nhận · {ch.pendingCount} chờ đối soát ·{" "}
                                {ch.creditCount} bảo lưu
                              </small>
                            </div>
                          ))}
                        </div>
                      </section>

                      <section className="admin-box">
                        <h2>Công suất & doanh thu 9 phòng</h2>
                        <p>
                          Tính chính xác theo số giờ khách ở cắt trong khung ngày đã chọn (kể cả
                          đơn qua đêm / qua ngày).
                        </p>
                        <div className="report-table-wrap">
                          <table className="report-table">
                            <thead>
                              <tr>
                                <th>Phòng</th>
                                <th>Đơn</th>
                                <th>Giờ ở</th>
                                <th>Công suất</th>
                                <th>Phụ thu</th>
                                <th>Doanh thu</th>
                              </tr>
                            </thead>
                            <tbody>
                              {reportData.occupancy.rooms.map((rm) => (
                                <tr key={rm.roomId}>
                                  <td>
                                    <strong>{rm.roomName}</strong>
                                  </td>
                                  <td>{rm.confirmedBookings}</td>
                                  <td>
                                    {rm.occupiedHours}h / {rm.availableHours}h
                                  </td>
                                  <td>
                                    <div className="report-occ-cell">
                                      <span>{rm.occupancyPct}%</span>
                                      <div className="report-bar-track mini" aria-hidden="true">
                                        <div
                                          className="report-bar-fill"
                                          style={{ width: `${Math.min(100, rm.occupancyPct)}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                  <td>{money(rm.surchargeRevenue)}</td>
                                  <td>
                                    <b>{money(rm.totalRevenue)}</b>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
