CREATE TABLE `memories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`topic` text NOT NULL,
	`content` text NOT NULL
);
