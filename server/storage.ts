import { type Song, type InsertSong, type DeviceType, type DisplayPreferences, type DeviceDisplayPrefs, songs } from "@shared/schema";
import { randomUUID } from "crypto";
import { db } from "./db";
import { eq } from "drizzle-orm";

export interface IStorage {
  getSongs(): Promise<Song[]>;
  getSong(id: string): Promise<Song | undefined>;
  createSong(song: InsertSong): Promise<Song>;
  updateSong(id: string, updates: Partial<InsertSong>): Promise<Song | undefined>;
  deleteSong(id: string): Promise<boolean>;
  toggleFavorite(id: string): Promise<Song | undefined>;
  updateScrollSpeed(id: string, scrollSpeed: number): Promise<Song | undefined>;
  updateLineSpacing(id: string, lineSpacing: number): Promise<Song | undefined>;
  updateDeviceDisplayPrefs(id: string, deviceType: DeviceType, prefs: DeviceDisplayPrefs): Promise<Song | undefined>;
  updateTranspose(id: string, transpose: number): Promise<Song | undefined>;
  updateFineTune(id: string, fineTune: number): Promise<Song | undefined>;
  updateTextContent(id: string, textContent: string): Promise<Song | undefined>;
  updateAudioGain(id: string, audioGain: number): Promise<Song | undefined>;
  replaceAudio(id: string, audioFileUrl: string, audioFileName: string, audioFileType: string): Promise<Song | undefined>;
  removeAudio(id: string): Promise<Song | undefined>;
}

export class MemStorage implements IStorage {
  private songs: Map<string, Song>;

  constructor() {
    this.songs = new Map();
  }

  async getSongs(): Promise<Song[]> {
    return Array.from(this.songs.values());
  }

  async getSong(id: string): Promise<Song | undefined> {
    return this.songs.get(id);
  }

  async createSong(insertSong: InsertSong): Promise<Song> {
    const id = randomUUID();
    const song: Song = { 
      id,
      title: insertSong.title,
      artist: insertSong.artist ?? null,
      fileName: insertSong.fileName,
      fileUrl: insertSong.fileUrl,
      fileType: insertSong.fileType,
      isFavorite: insertSong.isFavorite ?? false,
      audioFileName: insertSong.audioFileName ?? null,
      audioFileUrl: insertSong.audioFileUrl ?? null,
      audioFileType: insertSong.audioFileType ?? null,
      scrollSpeed: insertSong.scrollSpeed ?? 50,
      lineSpacing: insertSong.lineSpacing ?? 13,
      displayPreferences: (insertSong.displayPreferences ?? {}) as DisplayPreferences,
      transpose: insertSong.transpose ?? 0,
      fineTune: insertSong.fineTune ?? 0,
      textContent: insertSong.textContent ?? null,
      audioGain: insertSong.audioGain ?? 1.3,
      guitarType: insertSong.guitarType ?? null,
      tuning: insertSong.tuning ?? null,
    };
    this.songs.set(id, song);
    return song;
  }

  async updateSong(id: string, updates: Partial<InsertSong>): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { 
      ...song, 
      ...updates,
      displayPreferences: (updates.displayPreferences ?? song.displayPreferences ?? {}) as DisplayPreferences,
    };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async deleteSong(id: string): Promise<boolean> {
    return this.songs.delete(id);
  }

  async toggleFavorite(id: string): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, isFavorite: !song.isFavorite };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateScrollSpeed(id: string, scrollSpeed: number): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, scrollSpeed };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateLineSpacing(id: string, lineSpacing: number): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, lineSpacing };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateDeviceDisplayPrefs(id: string, deviceType: DeviceType, prefs: DeviceDisplayPrefs): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const currentPrefs = song.displayPreferences || {};
    const updatedPrefs: DisplayPreferences = {
      ...currentPrefs,
      [deviceType]: prefs,
    };
    const updatedSong = { ...song, displayPreferences: updatedPrefs };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateTranspose(id: string, transpose: number): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, transpose };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateFineTune(id: string, fineTune: number): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, fineTune };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateTextContent(id: string, textContent: string): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, textContent };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async updateAudioGain(id: string, audioGain: number): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, audioGain };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async replaceAudio(id: string, audioFileUrl: string, audioFileName: string, audioFileType: string): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { 
      ...song, 
      audioFileUrl, 
      audioFileName, 
      audioFileType,
      transpose: 0 
    };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }

  async removeAudio(id: string): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { 
      ...song, 
      audioFileUrl: null, 
      audioFileName: null, 
      audioFileType: null,
      transpose: 0,
      audioGain: 1.3
    };
    this.songs.set(id, updatedSong);
    return updatedSong;
  }
}

export class DbStorage implements IStorage {
  async getSongs(): Promise<Song[]> {
    return await db.select().from(songs);
  }

  async getSong(id: string): Promise<Song | undefined> {
    const result = await db.select().from(songs).where(eq(songs.id, id));
    return result[0];
  }

  async createSong(insertSong: InsertSong): Promise<Song> {
    const values = {
      ...insertSong,
      displayPreferences: (insertSong.displayPreferences ?? {}) as DisplayPreferences,
    };
    const result = await db.insert(songs).values(values).returning();
    return result[0];
  }

  async updateSong(id: string, updates: Partial<InsertSong>): Promise<Song | undefined> {
    const setValues: Record<string, unknown> = { ...updates };
    if (updates.displayPreferences !== undefined) {
      setValues.displayPreferences = updates.displayPreferences as DisplayPreferences;
    }
    const result = await db
      .update(songs)
      .set(setValues)
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async deleteSong(id: string): Promise<boolean> {
    const result = await db.delete(songs).where(eq(songs.id, id)).returning();
    return result.length > 0;
  }

  async toggleFavorite(id: string): Promise<Song | undefined> {
    const song = await this.getSong(id);
    if (!song) return undefined;
    
    const result = await db
      .update(songs)
      .set({ isFavorite: !song.isFavorite })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateScrollSpeed(id: string, scrollSpeed: number): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ scrollSpeed })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateLineSpacing(id: string, lineSpacing: number): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ lineSpacing })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateDeviceDisplayPrefs(id: string, deviceType: DeviceType, prefs: DeviceDisplayPrefs): Promise<Song | undefined> {
    const song = await this.getSong(id);
    if (!song) return undefined;
    
    const currentPrefs = (song.displayPreferences || {}) as DisplayPreferences;
    const updatedPrefs: DisplayPreferences = {
      ...currentPrefs,
      [deviceType]: prefs,
    };
    
    const result = await db
      .update(songs)
      .set({ displayPreferences: updatedPrefs })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateTranspose(id: string, transpose: number): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ transpose })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateFineTune(id: string, fineTune: number): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ fineTune })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateTextContent(id: string, textContent: string): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ textContent })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async updateAudioGain(id: string, audioGain: number): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ audioGain })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async replaceAudio(id: string, audioFileUrl: string, audioFileName: string, audioFileType: string): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ 
        audioFileUrl, 
        audioFileName, 
        audioFileType,
        transpose: 0 
      })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }

  async removeAudio(id: string): Promise<Song | undefined> {
    const result = await db
      .update(songs)
      .set({ 
        audioFileUrl: null, 
        audioFileName: null, 
        audioFileType: null,
        transpose: 0,
        audioGain: 1.3
      })
      .where(eq(songs.id, id))
      .returning();
    return result[0];
  }
}

export const storage = new DbStorage();
