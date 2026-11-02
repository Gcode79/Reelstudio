CREATE TABLE `generation_segments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`jobId` int NOT NULL,
	`shotId` int NOT NULL,
	`position` int NOT NULL,
	`requestedDurationSeconds` int NOT NULL,
	`prompt` text NOT NULL,
	`status` enum('queued','starting','running','saving','completed','failed') NOT NULL DEFAULT 'queued',
	`providerInteractionId` varchar(191),
	`providerFileUri` text,
	`assetKey` varchar(512),
	`retryAssetKey` varchar(512),
	`attemptCount` int NOT NULL DEFAULT 0,
	`extensionCount` int NOT NULL DEFAULT 0,
	`providerUsageSeconds` int NOT NULL DEFAULT 0,
	`actualDurationMilliseconds` int NOT NULL DEFAULT 0,
	`errorMessage` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `generation_segments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `generation_jobs` MODIFY COLUMN `status` enum('queued','running','assembling','completed','failed') NOT NULL DEFAULT 'queued';--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `providerModel` varchar(64) DEFAULT 'gemini-omni-1.1-flash' NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `narrationInteractionId` varchar(191);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `narrationStatus` enum('not_requested','queued','running','completed','failed') DEFAULT 'not_requested' NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `narrationAssetKey` varchar(512);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `musicInteractionId` varchar(191);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `musicStatus` enum('not_requested','queued','running','completed','failed') DEFAULT 'not_requested' NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `musicAssetKey` varchar(512);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `requestedDurationSeconds` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `maxAttemptsPerSegment` int DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `reservedCredits` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `trialCreditsReserved` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `paidCreditsReserved` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `billedCredits` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `generatedDurationSeconds` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `finalDurationSeconds` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `outputStorageKey` varchar(512);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `workerLockToken` varchar(64);--> statement-breakpoint
ALTER TABLE `generation_jobs` ADD `workerLeaseUntil` timestamp;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `narrationScript` text;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `narrationVoice` varchar(64) DEFAULT 'Kore' NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `musicPrompt` text;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `narrationStorageKey` varchar(512);--> statement-breakpoint
ALTER TABLE `video_projects` ADD `musicStorageKey` varchar(512);--> statement-breakpoint
ALTER TABLE `video_projects` ADD `narrationEnabled` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `musicEnabled` int DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `musicStyle` varchar(64) DEFAULT 'cinematic-ambient' NOT NULL;--> statement-breakpoint
ALTER TABLE `generation_segments` ADD CONSTRAINT `generation_segments_jobId_generation_jobs_id_fk` FOREIGN KEY (`jobId`) REFERENCES `generation_jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generation_segments` ADD CONSTRAINT `generation_segments_shotId_video_shots_id_fk` FOREIGN KEY (`shotId`) REFERENCES `video_shots`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `generation_segments_job_position_idx` ON `generation_segments` (`jobId`,`position`);
