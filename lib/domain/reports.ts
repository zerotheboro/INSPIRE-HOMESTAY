import { type Room } from "../inspire";
import {
  BOOKING_CHANNELS,
  BOOKING_CHANNEL_LABELS,
  type BookingChannel,
} from "../policies";
import { isBookingChannel } from "./lifecycle";

export type ReportBookingInput = {
  id: string;
  room: number | null;
  start: string;
  end: string;
  status: string;
  data: Record<string, unknown>;
};

export type ChannelReportRow = {
  channel: BookingChannel;
  label: string;
  confirmedCount: number;
  pendingCount: number;
  creditCount: number;
  totalCount: number;
  revenue: number;
  sharePct: number;
};

export type RoomOccupancyRow = {
  roomId: number;
  roomName: string;
  active: boolean;
  confirmedBookings: number;
  occupiedHours: number;
  availableHours: number;
  occupancyPct: number;
  roomRevenue: number;
  surchargeRevenue: number;
  totalRevenue: number;
};

export type OwnerReportSummary = {
  range: {
    from: string;
    to: string;
    days: number;
  };
  revenue: {
    confirmedCount: number;
    grossConfirmedRevenue: number;
    netCashRevenue: number;
    creditAppliedTotal: number;
    roomRevenue: number;
    breakfastRevenue: number;
    surchargeRevenue: number;
    totalExtraHours: number;
    pendingCount: number;
    pendingRevenue: number;
    cancelledCount: number;
  };
  credits: {
    totalCount: number;
    activeCount: number;
    activeAmount: number;
    redeemedCount: number;
    redeemedAmount: number;
    expiredCount: number;
    expiredAmount: number;
  };
  occupancy: {
    totalOccupiedHours: number;
    totalAvailableHours: number;
    overallOccupancyPct: number;
    rooms: RoomOccupancyRow[];
  };
  channels: ChannelReportRow[];
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_REPORT_SPAN_DAYS = 366;

export function parseReportDateRange(
  fromParam: string | null,
  toParam: string | null,
  fallbackToday: string,
): { ok: true; from: string; to: string; days: number } | { ok: false; error: string } {
  const defaultFrom = fallbackToday.slice(0, 8) + "01";
  const from = (fromParam?.trim() || defaultFrom);
  const to = (toParam?.trim() || fallbackToday);

  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    return { ok: false, error: "Định dạng ngày báo cáo không hợp lệ (YYYY-MM-DD)." };
  }
  const fromMs = Date.parse(from + "T00:00:00Z");
  const toMs = Date.parse(to + "T00:00:00Z");
  if (
    !Number.isFinite(fromMs) ||
    !Number.isFinite(toMs) ||
    new Date(fromMs).toISOString().slice(0, 10) !== from ||
    new Date(toMs).toISOString().slice(0, 10) !== to
  ) {
    return { ok: false, error: "Ngày báo cáo không tồn tại trên lịch." };
  }
  if (fromMs > toMs) {
    return { ok: false, error: "Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc." };
  }
  const days = Math.round((toMs - fromMs) / 86_400_000) + 1;
  if (days > MAX_REPORT_SPAN_DAYS) {
    return {
      ok: false,
      error: `Khoảng thời gian báo cáo tối đa là ${MAX_REPORT_SPAN_DAYS} ngày.`,
    };
  }
  return { ok: true, from, to, days };
}

function safeMoney(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function buildOwnerReport(
  bookings: readonly ReportBookingInput[],
  rooms: readonly Room[],
  range: { from: string; to: string; days: number },
  nowIso = new Date().toISOString(),
): OwnerReportSummary {
  const windowStart = `${range.from}T00:00`;
  const windowStartMs = Date.parse(windowStart + "Z");
  const windowEndMs = windowStartMs + range.days * 86_400_000;
  const windowEnd = new Date(windowEndMs).toISOString().slice(0, 16);
  const availableHoursPerRoom = range.days * 24;

  let confirmedCount = 0;
  let grossConfirmedRevenue = 0;
  let creditAppliedTotal = 0;
  let roomRevenue = 0;
  let breakfastRevenue = 0;
  let surchargeRevenue = 0;
  let totalExtraHours = 0;
  let pendingCount = 0;
  let pendingRevenue = 0;
  let cancelledCount = 0;

  let creditTotalCount = 0;
  let creditActiveCount = 0;
  let creditActiveAmount = 0;
  let creditRedeemedCount = 0;
  let creditRedeemedAmount = 0;
  let creditExpiredCount = 0;
  let creditExpiredAmount = 0;

  const channelMap = new Map<BookingChannel, ChannelReportRow>(
    BOOKING_CHANNELS.map((ch) => [
      ch,
      {
        channel: ch,
        label: BOOKING_CHANNEL_LABELS[ch],
        confirmedCount: 0,
        pendingCount: 0,
        creditCount: 0,
        totalCount: 0,
        revenue: 0,
        sharePct: 0,
      },
    ]),
  );

  const roomMap = new Map<number, RoomOccupancyRow>(
    rooms.map((rm) => [
      rm.id,
      {
        roomId: rm.id,
        roomName: rm.name,
        active: rm.active,
        confirmedBookings: 0,
        occupiedHours: 0,
        availableHours: availableHoursPerRoom,
        occupancyPct: 0,
        roomRevenue: 0,
        surchargeRevenue: 0,
        totalRevenue: 0,
      },
    ]),
  );

  for (const b of bookings) {
    const startsInRange = b.start >= windowStart && b.start < windowEnd;
    const channel: BookingChannel = isBookingChannel(b.data.source)
      ? b.data.source
      : "website";
    const chRow = channelMap.get(channel)!;

    // 1. Occupancy hours: clip every confirmed room stay overlapping [windowStartMs, windowEndMs)
    if (b.status === "confirmed" && b.room != null) {
      const rmRow = roomMap.get(Number(b.room));
      if (rmRow) {
        const sMs = Date.parse(b.start + "Z");
        const eMs = Date.parse(b.end + "Z");
        if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs > sMs) {
          const overlapStart = Math.max(sMs, windowStartMs);
          const overlapEnd = Math.min(eMs, windowEndMs);
          if (overlapEnd > overlapStart) {
            rmRow.occupiedHours += (overlapEnd - overlapStart) / 3_600_000;
          }
        }
      }
    }

    // 2. Revenue & counts attributed by booking check-in start inside [windowStart, windowEnd)
    if (!startsInRange) continue;

    if (b.status === "confirmed") {
      const total = safeMoney(b.data.total);
      const rmPrice = b.room != null ? safeMoney(b.data.price) : 0;
      const bfast = safeMoney(b.data.breakfastTotal);
      const surcharge = safeMoney(b.data.surchargeAmount);
      const extraHrs = Math.max(0, Math.floor(Number(b.data.extraHours) || 0));
      const appliedCredit = Math.min(total, safeMoney(b.data.creditAppliedAmount));

      confirmedCount++;
      grossConfirmedRevenue += total;
      creditAppliedTotal += appliedCredit;
      roomRevenue += rmPrice;
      breakfastRevenue += bfast;
      surchargeRevenue += surcharge;
      totalExtraHours += extraHrs;

      chRow.confirmedCount++;
      chRow.totalCount++;
      chRow.revenue += total;

      if (b.room != null) {
        const rmRow = roomMap.get(Number(b.room));
        if (rmRow) {
          rmRow.confirmedBookings++;
          rmRow.roomRevenue += rmPrice;
          rmRow.surchargeRevenue += surcharge;
          rmRow.totalRevenue += total;
        }
      }
    } else if (b.status === "pending") {
      const total = safeMoney(b.data.total);
      pendingCount++;
      pendingRevenue += total;
      chRow.pendingCount++;
      chRow.totalCount++;
    } else if (b.status === "credit_reserved") {
      const amount = safeMoney(b.data.creditAmount ?? b.data.total);
      const redeemedBy =
        typeof b.data.creditUsedByBookingId === "string"
          ? b.data.creditUsedByBookingId
          : "";
      const expiresAt =
        typeof b.data.creditExpiresAt === "string" ? b.data.creditExpiresAt : "";

      creditTotalCount++;
      chRow.creditCount++;
      chRow.totalCount++;

      if (redeemedBy) {
        creditRedeemedCount++;
        creditRedeemedAmount += safeMoney(b.data.creditRedeemedAmount ?? amount);
      } else if (expiresAt && expiresAt > nowIso) {
        creditActiveCount++;
        creditActiveAmount += amount;
      } else {
        creditExpiredCount++;
        creditExpiredAmount += amount;
      }
    } else if (b.status === "cancelled") {
      cancelledCount++;
    }
  }

  // Finalize channel share percentages
  const totalChannelOrders = Array.from(channelMap.values()).reduce(
    (sum, c) => sum + c.totalCount,
    0,
  );
  const channels = Array.from(channelMap.values()).map((c) => ({
    ...c,
    sharePct:
      grossConfirmedRevenue > 0
        ? round1((c.revenue / grossConfirmedRevenue) * 100)
        : totalChannelOrders > 0
          ? round1((c.totalCount / totalChannelOrders) * 100)
          : 0,
  }));

  // Finalize per-room occupancy metrics
  let totalOccupiedHours = 0;
  const roomRows = Array.from(roomMap.values()).map((rm) => {
    const clampedHours = Math.min(availableHoursPerRoom, rm.occupiedHours);
    totalOccupiedHours += clampedHours;
    return {
      ...rm,
      occupiedHours: round1(clampedHours),
      occupancyPct:
        availableHoursPerRoom > 0
          ? round1((clampedHours / availableHoursPerRoom) * 100)
          : 0,
    };
  });

  const totalAvailableHours = rooms.length * availableHoursPerRoom;

  return {
    range,
    revenue: {
      confirmedCount,
      grossConfirmedRevenue,
      netCashRevenue: Math.max(0, grossConfirmedRevenue - creditAppliedTotal),
      creditAppliedTotal,
      roomRevenue,
      breakfastRevenue,
      surchargeRevenue,
      totalExtraHours,
      pendingCount,
      pendingRevenue,
      cancelledCount,
    },
    credits: {
      totalCount: creditTotalCount,
      activeCount: creditActiveCount,
      activeAmount: creditActiveAmount,
      redeemedCount: creditRedeemedCount,
      redeemedAmount: creditRedeemedAmount,
      expiredCount: creditExpiredCount,
      expiredAmount: creditExpiredAmount,
    },
    occupancy: {
      totalOccupiedHours: round1(totalOccupiedHours),
      totalAvailableHours,
      overallOccupancyPct:
        totalAvailableHours > 0
          ? round1((totalOccupiedHours / totalAvailableHours) * 100)
          : 0,
      rooms: roomRows,
    },
    channels,
  };
}
