import {
  BOOKING_CHANNELS,
  CANCEL_CREDIT_DAYS,
  type BookingChannel,
} from "../policies";

export const STAY_STATUSES = ["not_arrived", "checked_in", "checked_out"] as const;
export type StayStatus = (typeof STAY_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "unpaid",
  "pending_review",
  "paid_full",
  "credit_held",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export function isBookingChannel(value: unknown): value is BookingChannel {
  return (
    typeof value === "string" &&
    (BOOKING_CHANNELS as readonly string[]).includes(value)
  );
}

export function isStayStatus(value: unknown): value is StayStatus {
  return (
    typeof value === "string" &&
    (STAY_STATUSES as readonly string[]).includes(value)
  );
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return (
    typeof value === "string" &&
    (PAYMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function buildCreditCode(bookingId: string): string {
  return "BL-" + bookingId.replace(/^INS-/, "");
}

export function computeCreditExpiryIso(
  fromMs = Date.now(),
  creditDays = CANCEL_CREDIT_DAYS,
): string {
  return new Date(fromMs + creditDays * 86_400_000).toISOString();
}

export function evaluateCreditRedemption(
  status: string,
  data: Record<string, unknown>,
  nowIso = new Date().toISOString(),
): { ok: true; creditAmount: number; creditCode: string } | { ok: false; error: string } {
  if (status !== "credit_reserved") {
    return {
      ok: false,
      error: "Đơn được chọn không ở trạng thái bảo lưu 30 ngày.",
    };
  }
  if (typeof data.creditUsedByBookingId === "string" && data.creditUsedByBookingId) {
    return {
      ok: false,
      error: `Mã bảo lưu này đã được cấn trừ cho đơn ${data.creditUsedByBookingId}.`,
    };
  }
  const expiresAt = typeof data.creditExpiresAt === "string" ? data.creditExpiresAt : "";
  if (!expiresAt || expiresAt <= nowIso) {
    return {
      ok: false,
      error: "Mã bảo lưu đã quá thời hạn 30 ngày theo quy định.",
    };
  }
  const creditAmount = Math.max(0, Math.round(Number(data.creditAmount ?? data.total) || 0));
  if (creditAmount <= 0) {
    return {
      ok: false,
      error: "Giá trị bảo lưu không hợp lệ để cấn trừ.",
    };
  }
  const creditCode =
    typeof data.creditCode === "string" && data.creditCode
      ? data.creditCode
      : "BL-INSPIRE";
  return { ok: true, creditAmount, creditCode };
}
