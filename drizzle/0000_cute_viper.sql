CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`room` integer,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`status` text NOT NULL,
	`data` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `config` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL
);
