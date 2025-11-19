import { type Song, type InsertSong } from "@shared/schema";
import { randomUUID } from "crypto";

export interface IStorage {
  getSongs(): Promise<Song[]>;
  getSong(id: string): Promise<Song | undefined>;
  createSong(song: InsertSong): Promise<Song>;
  updateSong(id: string, updates: Partial<InsertSong>): Promise<Song | undefined>;
  deleteSong(id: string): Promise<boolean>;
  toggleFavorite(id: string): Promise<Song | undefined>;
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
      fileName: insertSong.fileName,
      fileUrl: insertSong.fileUrl,
      fileType: insertSong.fileType,
      isFavorite: insertSong.isFavorite ?? false,
      audioFileName: insertSong.audioFileName ?? null,
      audioFileUrl: insertSong.audioFileUrl ?? null,
      audioFileType: insertSong.audioFileType ?? null,
    };
    this.songs.set(id, song);
    return song;
  }

  async updateSong(id: string, updates: Partial<InsertSong>): Promise<Song | undefined> {
    const song = this.songs.get(id);
    if (!song) return undefined;
    
    const updatedSong = { ...song, ...updates };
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
}

export const storage = new MemStorage();
