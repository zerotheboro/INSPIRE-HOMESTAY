import { EXTRA_HOUR_FEE, MAX_EXTRA_HOURS } from "../policies";

export type SurchargeBreakdown = {
  baseTotal: number;
  extraHours: number;
  extraHourFee: number;
  surchargeAmount: number;
  total: number;
};

export function validateExtraHours(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0 || num > MAX_EXTRA_HOURS) {
    return null;
  }
  return num;
}

export function calculateExtraHourSurcharge(
  extraHours: number,
  feePerHour = EXTRA_HOUR_FEE,
): number {
  const hrs = validateExtraHours(extraHours);
  if (hrs === null) {
    throw new Error(`Số giờ phụ thu không hợp lệ (0–${MAX_EXTRA_HOURS} giờ).`);
  }
  return hrs * feePerHour;
}

export function calculateBookingTotals(params: {
  roomPrice: number | null | undefined;
  breakfastTotal?: number | null | undefined;
  existingBaseTotal?: number | null | undefined;
  extraHours?: number;
  feePerHour?: number;
}): SurchargeBreakdown {
  const computedBase =
    typeof params.existingBaseTotal === "number" &&
    Number.isFinite(params.existingBaseTotal) &&
    params.existingBaseTotal >= 0
      ? Math.round(params.existingBaseTotal)
      : Math.max(0, Math.round((params.roomPrice ?? 0) + (params.breakfastTotal ?? 0)));
  const extraHours = validateExtraHours(params.extraHours ?? 0) ?? 0;
  const extraHourFee = params.feePerHour ?? EXTRA_HOUR_FEE;
  const surchargeAmount = calculateExtraHourSurcharge(extraHours, extraHourFee);
  return {
    baseTotal: computedBase,
    extraHours,
    extraHourFee,
    surchargeAmount,
    total: computedBase + surchargeAmount,
  };
}
