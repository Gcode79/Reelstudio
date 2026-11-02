CREATE TABLE `billing_accounts` (
	`userId` int NOT NULL,
	`plan` enum('free','creator','pro','studio') NOT NULL DEFAULT 'free',
	`trialStartedAt` timestamp,
	`trialEndsAt` timestamp,
	`trialCreditsGrantedAt` timestamp,
	`stripeCustomerId` varchar(191),
	`stripeSubscriptionId` varchar(191),
	`subscriptionStatus` varchar(32) NOT NULL DEFAULT 'free',
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `billing_accounts_userId` PRIMARY KEY(`userId`),
	CONSTRAINT `billing_accounts_stripeCustomerId_unique` UNIQUE(`stripeCustomerId`),
	CONSTRAINT `billing_accounts_stripeSubscriptionId_unique` UNIQUE(`stripeSubscriptionId`)
);
--> statement-breakpoint
CREATE TABLE `billing_payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`checkoutSessionId` varchar(191) NOT NULL,
	`stripeCustomerId` varchar(191),
	`paymentIntentId` varchar(191),
	`invoiceId` varchar(191),
	`stripeSubscriptionId` varchar(191),
	`productKey` varchar(64) NOT NULL,
	`productName` varchar(128) NOT NULL,
	`amountTotal` int NOT NULL DEFAULT 0,
	`currency` varchar(8) NOT NULL DEFAULT 'usd',
	`status` enum('pending','processing','paid','canceled','failed') NOT NULL DEFAULT 'pending',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `billing_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `billing_payments_checkoutSessionId_unique` UNIQUE(`checkoutSessionId`)
);
--> statement-breakpoint
CREATE TABLE `credit_transactions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`amount` int NOT NULL,
	`kind` enum('trial_grant','subscription_grant','credit_pack','usage_debit','refund') NOT NULL,
	`sourceKey` varchar(191) NOT NULL,
	`description` varchar(255) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `credit_transactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `credit_transactions_sourceKey_unique` UNIQUE(`sourceKey`)
);
--> statement-breakpoint
CREATE TABLE `credit_wallets` (
	`userId` int NOT NULL,
	`balance` int NOT NULL DEFAULT 0,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `credit_wallets_userId` PRIMARY KEY(`userId`)
);
--> statement-breakpoint
CREATE TABLE `generation_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`projectId` int NOT NULL,
	`status` enum('queued','running','completed','failed') NOT NULL DEFAULT 'queued',
	`providerJobId` varchar(191),
	`errorMessage` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `generation_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `processed_stripe_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`eventId` varchar(191) NOT NULL,
	`eventType` varchar(128) NOT NULL,
	`processedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `processed_stripe_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `processed_stripe_events_eventId_unique` UNIQUE(`eventId`)
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`stripeSubscriptionId` varchar(191) NOT NULL,
	`stripeCustomerId` varchar(191),
	`plan` enum('creator','pro','studio') NOT NULL,
	`status` varchar(32) NOT NULL,
	`currentPeriodStart` timestamp,
	`currentPeriodEnd` timestamp,
	`cancelAtPeriodEnd` int NOT NULL DEFAULT 0,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `subscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `subscriptions_stripeSubscriptionId_unique` UNIQUE(`stripeSubscriptionId`)
);
--> statement-breakpoint
CREATE TABLE `video_projects` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`title` varchar(160) NOT NULL,
	`prompt` text NOT NULL,
	`durationSeconds` int NOT NULL DEFAULT 30,
	`status` enum('draft','queued','generating','ready','failed') NOT NULL DEFAULT 'draft',
	`previewUrl` varchar(512),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `video_projects_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `video_shots` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectId` int NOT NULL,
	`position` int NOT NULL,
	`prompt` text NOT NULL,
	`visualStyle` varchar(64) NOT NULL,
	`durationSeconds` int NOT NULL DEFAULT 6,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `video_shots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `billing_accounts` ADD CONSTRAINT `billing_accounts_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `billing_payments` ADD CONSTRAINT `billing_payments_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credit_transactions` ADD CONSTRAINT `credit_transactions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credit_wallets` ADD CONSTRAINT `credit_wallets_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD CONSTRAINT `generation_jobs_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD CONSTRAINT `generation_jobs_projectId_video_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `video_projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `video_projects` ADD CONSTRAINT `video_projects_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `video_shots` ADD CONSTRAINT `video_shots_projectId_video_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `video_projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `billing_payments_user_created_idx` ON `billing_payments` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `credit_transactions_user_created_idx` ON `credit_transactions` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `generation_jobs_user_created_idx` ON `generation_jobs` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `subscriptions_user_status_idx` ON `subscriptions` (`userId`,`status`);--> statement-breakpoint
CREATE INDEX `video_projects_user_updated_idx` ON `video_projects` (`userId`,`updatedAt`);--> statement-breakpoint
CREATE INDEX `video_shots_project_position_idx` ON `video_shots` (`projectId`,`position`);