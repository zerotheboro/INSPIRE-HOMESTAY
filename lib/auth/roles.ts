import {
  ROOM_CLEAN_STATUSES,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  type RoomCleanStatus,
  type StaffRole,
} from "../policies";

/**
 * Declarative RBAC permission catalog for Inspire Homestay & Coffee.
 * Adjust role capabilities here without scattering checks across routes or UI.
 */
export const PERMISSIONS = [
  "schedule:view",
  "rooms:clean",
  "orders:view_pii",
  "orders:create_manual",
  "orders:update_status",
  "docs:view",
  "docs:delete",
  "rooms:manage",
  "blocks:manage",
  "services:manage",
  "reports:view",
  "users:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSION_MAP: Record<StaffRole, ReadonlySet<Permission>> = {
  owner: new Set<Permission>(PERMISSIONS),
  receptionist: new Set<Permission>([
    "schedule:view",
    "rooms:clean",
    "orders:view_pii",
    "orders:create_manual",
    "orders:update_status",
    "docs:view",
  ]),
  staff: new Set<Permission>([
    "schedule:view",
    "rooms:clean",
  ]),
};

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export function isRoomCleanStatus(value: unknown): value is RoomCleanStatus {
  return (
    typeof value === "string" &&
    (ROOM_CLEAN_STATUSES as readonly string[]).includes(value)
  );
}

export function can(
  role: StaffRole | null | undefined,
  permission: Permission,
): boolean {
  if (!role || !isStaffRole(role)) return false;
  return ROLE_PERMISSION_MAP[role].has(permission);
}

export function permissionsForRole(role: StaffRole): Permission[] {
  return Array.from(ROLE_PERMISSION_MAP[role]);
}

export { STAFF_ROLE_LABELS };
