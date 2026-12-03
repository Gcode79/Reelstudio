CREATE TABLE `render_limits` (
	`id` int NOT NULL,
	`utcDay` int NOT NULL DEFAULT 0,
	`estimatedCents` int NOT NULL DEFAULT 0,
	CONSTRAINT `render_limits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `subscription_checkouts` (
	`userId` int NOT NULL,
	`attemptId` varchar(36) NOT NULL,
	`plan` enum('creator','pro','studio') NOT NULL,
	`origin` varchar(512) NOT NULL,
	`payload` json NOT NULL,
	`sessionId` varchar(191),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `subscription_checkouts_userId` PRIMARY KEY(`userId`)
);
--> statement-breakpoint
ALTER TABLE `subscription_checkouts` ADD CONSTRAINT `subscription_checkouts_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO `render_limits` (`id`) VALUES (1);
