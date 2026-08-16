import { sql } from "drizzle-orm";
import { pgTable, text, varchar, boolean, integer, real, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Device types for per-device settings
export type DeviceType = "phone" | "tablet" | "desktop";

// Zod schemas for display preferences
export const deviceDisplayPrefsSchema = z.object({
  scrollSpeed: z.number(),
  lineSpacing: z.number(),
});

export const displayPreferencesSchema = z.object({
  phone: deviceDisplayPrefsSchema.optional(),
  tablet: deviceDisplayPrefsSchema.optional(),
  desktop: deviceDisplayPrefsSchema.optional(),
});

// Types derived from Zod schemas
export type DeviceDisplayPrefs = z.infer<typeof deviceDisplayPrefsSchema>;
export type DisplayPreferences = z.infer<typeof displayPreferencesSchema>;

export const songs = pgTable("songs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  artist: text("artist").default(sql`null`), // artist name for filtering
  fileName: text("file_name").notNull(),
  fileUrl: text("file_url").notNull(),
  fileType: text("file_type").notNull(), // "pdf" or "docx"
  isFavorite: boolean("is_favorite").notNull().default(false),
  audioFileName: text("audio_file_name").default(sql`null`),
  audioFileUrl: text("audio_file_url").default(sql`null`),
  audioFileType: text("audio_file_type").default(sql`null`), // "mp3", "wav", "m4a", etc.
  scrollSpeed: integer("scroll_speed").notNull().default(50), // pixels per second for auto-scroll (legacy, kept for migration)
  lineSpacing: integer("line_spacing").notNull().default(13), // line-height * 10 (legacy, kept for migration)
  displayPreferences: jsonb("display_preferences").$type<DisplayPreferences>().default({}), // per-device settings
  transpose: integer("transpose").notNull().default(0), // semitones to transpose audio (-12 to +12)
  fineTune: real("fine_tune").notNull().default(0), // fine-tune in semitones (e.g. -0.10 = -10 cents)
  textContent: text("text_content").default(sql`null`), // editable text content for DOCX files
  guitarType: text("guitar_type").default(sql`null`), // "acoustic" | "electric" | null (unset)
  tuning: text("tuning").default(sql`null`), // tuning label e.g. "Drop D"; null = standard tuning
  audioGain: real("audio_gain").notNull().default(1.3), // per-song audio gain (0.5-2.0, default 1.3)
});

export const insertSongSchema = createInsertSchema(songs).omit({
  id: true,
});

export type InsertSong = z.infer<typeof insertSongSchema>;
export type Song = typeof songs.$inferSelect;
