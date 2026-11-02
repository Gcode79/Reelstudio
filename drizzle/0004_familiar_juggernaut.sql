ALTER TABLE `video_projects` ADD `transitionStyle` enum('cut','crossfade') DEFAULT 'cut' NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `transitionDurationMs` int DEFAULT 350 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `captionsEnabled` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `narrationVolume` int DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_projects` ADD `musicVolume` int DEFAULT 20 NOT NULL;