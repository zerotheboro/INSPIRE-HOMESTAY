import { normalizeBufferMinutes } from "../domain/availability";
import { TURNOVER_BUFFER_MINUTES } from "../policies";

const HEX64_RE = /^[0-9a-f]{64}$/;

export function activeBookingSql(alias = ""): string {
  const p = alias ? alias + "." : "";
  return `(${p}status IN ('pending','confirmed') OR (${p}status='holding' AND json_extract(${p}data,'$.holdExpires') > ?))`;
}

/**
 * SQLite expression computing `YYYY-MM-DDTHH:mm` shifted by `+bufferMinutes`.
 * Uses `strftime('%Y-%m-%dT%H:%M', ...)` (preserving 'T') so lexicographical
 * comparisons stay chronologically accurate across day, leap-year, and year boundaries.
 */
export function bufferedEndSql(
  endExpr: string,
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
): string {
  const buf = normalizeBufferMinutes(bufferMinutes);
  if (buf === 0) return endExpr;
  return `strftime('%Y-%m-%dT%H:%M', ${endExpr}, '+${buf} minutes')`;
}

/**
 * SQLite predicate checking whether two room bookings `(startA, endA)` and `(startB, endB)`
 * conflict when accounting for the cleaning turnover buffer after each stay.
 *
 * Note: placeholder order within `(endAExpr, startAExpr)` / `(endBExpr, startBExpr)`:
 * `${startAExpr} < bufferedEnd(${endBExpr}) AND ${startBExpr} < bufferedEnd(${endAExpr})`.
 * When `other` is A and bound `(?, ?)` is `(newEnd, newStart)`, placeholders remain `(newEnd, newStart)`.
 */
export function bookingOverlapSql(
  startAExpr: string,
  endAExpr: string,
  endBExpr: string,
  startBExpr: string,
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
): string {
  const bufferedB = bufferedEndSql(endBExpr, bufferMinutes);
  const bufferedA = bufferedEndSql(endAExpr, bufferMinutes);
  return `(${startAExpr} < ${bufferedB} AND ${startBExpr} < ${bufferedA})`;
}

/**
 * Manual room blocks occupy their exact `[start, end)` window without automatic buffer padding.
 */
export function noBlockOverlapSql(
  roomExpr: string,
  endExpr: string,
  startExpr: string,
): string {
  return `NOT EXISTS (SELECT 1 FROM json_each(COALESCE((SELECT value FROM config WHERE key='blocks'),?)) AS block WHERE CAST(json_extract(block.value,'$.room') AS INTEGER)=${roomExpr} AND json_extract(block.value,'$.start') < ${endExpr} AND json_extract(block.value,'$.end') > ${startExpr})`;
}

export function isCompletedRoomBooking(
  room: unknown,
  data: Record<string, unknown>,
): boolean {
  if (room == null) return true;
  return (
    typeof data.submittedAt === "string" &&
    data.submittedAt.length > 0 &&
    typeof data.completionTokenHash === "string" &&
    HEX64_RE.test(data.completionTokenHash) &&
    data.holdTokenHash == null
  );
}

export function completedBookingSql(alias = ""): string {
  const p = alias ? alias + "." : "";
  return `(${p}room IS NULL OR (json_type(${p}data,'$.submittedAt')='text' AND length(json_extract(${p}data,'$.submittedAt'))>0 AND json_type(${p}data,'$.completionTokenHash')='text' AND length(json_extract(${p}data,'$.completionTokenHash'))=64 AND NOT (json_extract(${p}data,'$.completionTokenHash') GLOB '*[^0-9a-f]*') AND COALESCE(json_type(${p}data,'$.holdTokenHash'),'null')='null'))`;
}
