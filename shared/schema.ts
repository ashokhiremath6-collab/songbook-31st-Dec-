import { sql } from "drizzle-orm";
import { pgTable, text, varchar, boolean, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const songs = pgTable("songs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  fileName: text("file_name").notNull(),
  fileUrl: text("file_url").notNull(),
  fileType: text("file_type").notNull(), // "pdf" or "docx"
  isFavorite: boolean("is_favorite").notNull().default(false),
  audioFileName: text("audio_file_name").default(sql`null`),
  audioFileUrl: text("audio_file_url").default(sql`null`),
  audioFileType: text("audio_file_type").default(sql`null`), // "mp3", "wav", "m4a", etc.
  audioFileName2: text("audio_file_name_2").default(sql`null`),
  audioFileUrl2: text("audio_file_url_2").default(sql`null`),
  audioFileType2: text("audio_file_type_2").default(sql`null`), // "mp3", "wav", "m4a", etc.
  scrollSpeed: integer("scroll_speed").notNull().default(50), // pixels per second for auto-scroll
  lineSpacing: integer("line_spacing").notNull().default(13), // line-height * 10 (default 1.3)
  transpose: integer("transpose").notNull().default(0), // semitones to transpose audio (-12 to +12)
  textContent: text("text_content").default(sql`null`), // editable text content for DOCX files
});

export const insertSongSchema = createInsertSchema(songs).omit({
  id: true,
});

export type InsertSong = z.infer<typeof insertSongSchema>;
export type Song = typeof songs.$inferSelect;
