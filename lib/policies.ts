/**
 * Single Source of Truth for Inspire Homestay & Coffee business policies.
 * Update values here so UI, domain helpers, APIs, and tests stay consistent.
 */

export const HOLD_MINUTES = 20;
/**
 * Cleaning turnover buffer between two room stays (minutes).
 * Applied across `lib/domain/availability.ts`, `lib/db/queries.ts`, APIs, and UI.
 */
export const TURNOVER_BUFFER_MINUTES = 60;
export const EXTRA_HOUR_FEE = 50000;
export const MAX_EXTRA_HOURS = 24;
export const CANCEL_CREDIT_DAYS = 30;
export const BREAKFAST_PRICE = 50000;

export const HOTLINE_PHONE = "0937729001";
export const HOTLINE_PHONE_LABEL = "0937 729 001";
export const SALES_PHONE = "0942073281";
export const SALES_PHONE_LABEL = "0942 073 281";
export const CONTACT_EMAIL = "nhatlinhinspire@gmail.com";
export const CONTACT_ADDRESS = "874/K2/16C Bùi Hữu Nghĩa, Phường Biên Hòa, Tỉnh Đồng Nai";
export const CONTACT_FACEBOOK_URL = "https://www.facebook.com/profile.php?id=61594728898730&sk=about";
export const CONTACT_ZALO_GROUP_URL = "https://zalo.me/g/cl97hmdq1hursumhlg06";

export const BOOKING_CHANNELS = ["website", "zalo", "facebook", "phone", "walk_in"] as const;
export type BookingChannel = (typeof BOOKING_CHANNELS)[number];
export const BOOKING_CHANNEL_LABELS: Record<BookingChannel, string> = {
  website: "Website",
  zalo: "Zalo",
  facebook: "Facebook",
  phone: "Điện thoại",
  walk_in: "Trực tiếp",
};

export const STAY_STATUS_LABELS = {
  not_arrived: "Chưa nhận phòng",
  checked_in: "Đang lưu trú",
  checked_out: "Đã trả phòng",
} as const;

export const STAFF_ROLES = ["owner", "receptionist", "staff"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Chủ homestay",
  receptionist: "Lễ tân",
  staff: "Nhân viên",
};

export const ROOM_CLEAN_STATUSES = ["clean", "dirty", "cleaning", "maintenance"] as const;
export type RoomCleanStatus = (typeof ROOM_CLEAN_STATUSES)[number];
export const ROOM_CLEAN_LABELS: Record<RoomCleanStatus, string> = {
  clean: "Sạch · Sẵn sàng",
  dirty: "Chưa dọn",
  cleaning: "Đang dọn",
  maintenance: "Bảo trì",
};

export const SESSION_COOKIE_NAME = "inspire_session";
export const SESSION_TTL_HOURS = 24 * 7;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
/** Cloudflare Workers WebCrypto PBKDF2 supports up to 100,000 iterations natively. */
export const PBKDF2_ITERATIONS = 100_000;
