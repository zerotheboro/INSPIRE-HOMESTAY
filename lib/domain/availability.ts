import { TURNOVER_BUFFER_MINUTES } from "../policies";

export type TimeRange = {
  start: string;
  end: string;
};

export type BusySlot = TimeRange & {
  room: number;
  kind?: "booking" | "block";
};

export function normalizeBufferMinutes(minutes = TURNOVER_BUFFER_MINUTES): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.floor(minutes);
}

/**
 * Adds `minutes` to a `YYYY-MM-DDTHH:mm` wall-clock datetime string,
 * accurately rolling across midnight, month ends, leap days, and year ends.
 */
export function addMinutesLocalIso(localDt: string, minutes: number): string {
  const ms = Date.parse(localDt + "Z");
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid local datetime: ${localDt}`);
  }
  return new Date(ms + minutes * 60_000).toISOString().slice(0, 16);
}

/**
 * Effective end of a room booking on the sales calendar (`end + turnoverBuffer`).
 */
export function effectiveBookingEnd(
  end: string,
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
): string {
  const buf = normalizeBufferMinutes(bufferMinutes);
  return buf === 0 ? end : addMinutesLocalIso(end, buf);
}

/**
 * Two room bookings A and B conflict iff their buffered occupancy windows
 * `[start, end + buf)` overlap: `A.start < B.end + buf && B.start < A.end + buf`.
 */
export function doBookingsOverlap(
  a: TimeRange,
  b: TimeRange,
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
): boolean {
  const endA = effectiveBookingEnd(a.end, bufferMinutes);
  const endB = effectiveBookingEnd(b.end, bufferMinutes);
  return a.start < endB && b.start < endA;
}

/**
 * Manual admin blocks use their exact `[start, end)` window without adding an automatic buffer.
 */
export function doesBookingOverlapBlock(booking: TimeRange, block: TimeRange): boolean {
  return booking.start < block.end && block.start < booking.end;
}

/**
 * Checks whether a candidate room booking conflicts with any busy slot (active booking or manual block).
 */
export function hasRoomConflict(
  roomId: number,
  candidate: TimeRange,
  busySlots: readonly BusySlot[],
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
): boolean {
  for (const slot of busySlots) {
    if (slot.room !== roomId) continue;
    if (slot.kind === "block") {
      if (doesBookingOverlapBlock(candidate, slot)) return true;
    } else {
      if (doBookingsOverlap(candidate, slot, bufferMinutes)) return true;
    }
  }
  return false;
}
