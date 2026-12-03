CREATE TABLE `ideation_usage` (
	`scope` int NOT NULL,
	`day` int NOT NULL,
	`requests` int NOT NULL,
	CONSTRAINT `ideation_usage_scope` PRIMARY KEY(`scope`)
);
