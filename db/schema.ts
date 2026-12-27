import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
export const rooms = sqliteTable("rooms", { id: integer("id").primaryKey(), data: text("data").notNull() });
export const config = sqliteTable("config", { key: text("key").primaryKey(), value: text("value").notNull() });
export const bookings = sqliteTable("bookings", {
  id: text("id").primaryKey(), room: integer("room"), start: text("start").notNull(), end: text("end").notNull(),
  status: text("status").notNull(), data: text("data").notNull(), created: text("created").notNull()
});
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(),
});
export const sessions = sqliteTable("sessions", {
  idHash: text("id_hash").primaryKey(),
  userId: text("user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
});
