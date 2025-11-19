CREATE TABLE "songs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"file_url" text NOT NULL,
	"file_type" text NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"audio_file_name" text,
	"audio_file_url" text,
	"audio_file_type" text
);
