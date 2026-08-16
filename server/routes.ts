import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { validateUploadedFile, FileValidationError } from "./fileValidation";
import { objectStorageClient } from "./objectStorage";
import { z } from "zod";

export async function registerRoutes(app: Express): Promise<Server> {
  const objectStorageService = new ObjectStorageService();

  // Get all songs
  app.get("/api/songs", async (_req, res) => {
    try {
      const songs = await storage.getSongs();
      // Prevent browser caching to ensure fresh data after updates
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.json(songs);
    } catch (error) {
      console.error("Error fetching songs:", error);
      res.status(500).json({ error: "Failed to fetch songs" });
    }
  });

  // Get a single song
  app.get("/api/songs/:id", async (req, res) => {
    try {
      const song = await storage.getSong(req.params.id);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      // Prevent browser caching to ensure fresh data after updates
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.json(song);
    } catch (error) {
      console.error("Error fetching song:", error);
      res.status(500).json({ error: "Failed to fetch song" });
    }
  });

  // Create a new song - validates objectPath and file format on server side
  app.post("/api/songs", async (req, res) => {
    try {
      const createSongSchema = z.object({
        title: z.string().min(1),
        artist: z.string().optional(),
        fileName: z.string().min(1),
        objectPath: z.string().startsWith("/objects/"),
        fileType: z.enum(["pdf", "docx"]),
        audioObjectPath: z.string().startsWith("/objects/").optional(),
        audioFileName: z.string().optional(),
        audioFileType: z.string().optional(),
      });

      const validatedData = createSongSchema.parse(req.body);
      
      // Get the file object and validate it exists
      let file;
      try {
        file = await objectStorageService.getObjectEntityFile(validatedData.objectPath);
      } catch (error) {
        if (error instanceof ObjectNotFoundError) {
          return res.status(400).json({ error: "Uploaded file not found" });
        }
        throw error;
      }
      
      // Validate the uploaded file format by reading its magic bytes
      let actualFileType: "pdf" | "docx";
      try {
        const validation = await validateUploadedFile(file.bucket.name, file.name, objectStorageClient);
        if (validation.fileType !== "pdf" && validation.fileType !== "docx") {
          throw new FileValidationError("Only PDF and DOCX files are supported for sheet music");
        }
        actualFileType = validation.fileType;
      } catch (error) {
        if (error instanceof FileValidationError) {
          return res.status(400).json({ error: error.message });
        }
        throw error;
      }

      // Validate audio file if provided
      let audioFileUrl: string | null = null;
      let audioFileName: string | null = null;
      let audioFileType: string | null = null;

      if (validatedData.audioObjectPath) {
        try {
          const audioFile = await objectStorageService.getObjectEntityFile(validatedData.audioObjectPath);
          const audioValidation = await validateUploadedFile(audioFile.bucket.name, audioFile.name, objectStorageClient);
          
          if (audioValidation.fileType === "pdf" || audioValidation.fileType === "docx") {
            throw new FileValidationError("Audio file must be an audio format (MP3, WAV, M4A, OGG)");
          }

          audioFileUrl = validatedData.audioObjectPath;
          audioFileName = validatedData.audioFileName || null;
          audioFileType = audioValidation.fileType;
        } catch (error) {
          if (error instanceof ObjectNotFoundError) {
            return res.status(400).json({ error: "Uploaded audio file not found" });
          }
          if (error instanceof FileValidationError) {
            return res.status(400).json({ error: error.message });
          }
          throw error;
        }
      }
      
      const song = await storage.createSong({
        title: validatedData.title,
        artist: validatedData.artist || null,
        fileName: validatedData.fileName,
        fileUrl: validatedData.objectPath,
        fileType: actualFileType,
        isFavorite: false,
        audioFileName,
        audioFileUrl,
        audioFileType,
      });
      
      res.status(201).json(song);
    } catch (error) {
      console.error("Error creating song:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      if (error instanceof FileValidationError) {
        return res.status(400).json({ error: error.message });
      }
      res.status(400).json({ error: "Failed to create song" });
    }
  });

  // Update a song (title)
  app.patch("/api/songs/:id", async (req, res) => {
    try {
      const updateSchema = z.object({
        title: z.string().min(1).optional(),
        guitarType: z.enum(["acoustic", "electric"]).nullable().optional(),
        tuning: z.string().trim().max(50).nullable().optional(),
      });
      const validatedData = updateSchema.parse(req.body);
      // Normalize empty tuning to null (null = standard tuning)
      if (validatedData.tuning !== undefined && !validatedData.tuning) {
        validatedData.tuning = null;
      }
      
      const song = await storage.updateSong(req.params.id, validatedData);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating song:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update song" });
    }
  });

  // Toggle favorite
  app.post("/api/songs/:id/favorite", async (req, res) => {
    try {
      const song = await storage.toggleFavorite(req.params.id);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error toggling favorite:", error);
      res.status(500).json({ error: "Failed to toggle favorite" });
    }
  });

  // Update artist
  app.patch("/api/songs/:id/artist", async (req, res) => {
    try {
      const artistSchema = z.object({
        artist: z.string().nullable(),
      });
      const { artist } = artistSchema.parse(req.body);
      
      const song = await storage.updateSong(req.params.id, { artist });
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating artist:", error);
      res.status(500).json({ error: "Failed to update artist" });
    }
  });

  // Update scroll speed
  app.post("/api/songs/:id/scroll-speed", async (req, res) => {
    try {
      const scrollSpeedSchema = z.object({
        scrollSpeed: z.number().int().min(10).max(200),
      });
      const { scrollSpeed } = scrollSpeedSchema.parse(req.body);
      
      const song = await storage.updateScrollSpeed(req.params.id, scrollSpeed);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating scroll speed:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid scroll speed", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update scroll speed" });
    }
  });

  // Update line spacing
  app.post("/api/songs/:id/line-spacing", async (req, res) => {
    try {
      const lineSpacingSchema = z.object({
        lineSpacing: z.number().int().min(8).max(30),
      });
      const { lineSpacing } = lineSpacingSchema.parse(req.body);
      
      const song = await storage.updateLineSpacing(req.params.id, lineSpacing);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating line spacing:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid line spacing", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update line spacing" });
    }
  });

  // Update device-specific display preferences (scroll speed and line spacing per device type)
  app.post("/api/songs/:id/display-preferences", async (req, res) => {
    try {
      const displayPrefsSchema = z.object({
        deviceType: z.enum(["phone", "tablet", "desktop"]),
        scrollSpeed: z.number().int().min(10).max(200),
        lineSpacing: z.number().int().min(8).max(30),
      });
      const { deviceType, scrollSpeed, lineSpacing } = displayPrefsSchema.parse(req.body);
      
      const song = await storage.updateDeviceDisplayPrefs(req.params.id, deviceType, { scrollSpeed, lineSpacing });
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating display preferences:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid display preferences", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update display preferences" });
    }
  });

  // Update transpose (semitones)
  app.post("/api/songs/:id/transpose", async (req, res) => {
    try {
      const transposeSchema = z.object({
        transpose: z.number().int().min(-12).max(12),
      });
      const { transpose } = transposeSchema.parse(req.body);
      
      const song = await storage.updateTranspose(req.params.id, transpose);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating transpose:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid transpose value", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update transpose" });
    }
  });

  // Update audio gain (per-song volume control)
  app.post("/api/songs/:id/audio-gain", async (req, res) => {
    try {
      const audioGainSchema = z.object({
        audioGain: z.number().min(0.5).max(2.0),
      });
      const { audioGain } = audioGainSchema.parse(req.body);
      
      const song = await storage.updateAudioGain(req.params.id, audioGain);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating audio gain:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid audio gain value", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update audio gain" });
    }
  });

  // Replace audio with transposed version
  app.post("/api/songs/:id/replace-audio", async (req, res) => {
    try {
      const replaceAudioSchema = z.object({
        audioObjectPath: z.string().startsWith("/objects/"),
        audioFileName: z.string().min(1),
        audioFileType: z.string().min(1),
      });
      const validatedData = replaceAudioSchema.parse(req.body);

      // Validate the uploaded audio file exists
      try {
        const audioFile = await objectStorageService.getObjectEntityFile(validatedData.audioObjectPath);
        const audioValidation = await validateUploadedFile(audioFile.bucket.name, audioFile.name, objectStorageClient);
        
        if (audioValidation.fileType === "pdf" || audioValidation.fileType === "docx") {
          return res.status(400).json({ error: "File must be an audio format" });
        }
      } catch (error) {
        if (error instanceof ObjectNotFoundError) {
          return res.status(400).json({ error: "Uploaded audio file not found" });
        }
        throw error;
      }

      // Update the song with new audio and reset transpose to 0
      const song = await storage.replaceAudio(
        req.params.id,
        validatedData.audioObjectPath,
        validatedData.audioFileName,
        validatedData.audioFileType
      );

      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }

      res.json(song);
    } catch (error) {
      console.error("Error replacing audio:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to replace audio" });
    }
  });

  // Remove audio from a song (delete backing track)
  app.delete("/api/songs/:id/audio", async (req, res) => {
    try {
      const song = await storage.removeAudio(req.params.id);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error removing audio:", error);
      res.status(500).json({ error: "Failed to remove audio" });
    }
  });

  // Update text content for a song
  app.post("/api/songs/:id/text-content", async (req, res) => {
    try {
      const textContentSchema = z.object({
        textContent: z.preprocess(
          (val) => typeof val === "string" ? val.trim() : val,
          z.string()
            .min(1, "Text content cannot be empty")
            .max(500000, "Text content exceeds maximum length of 500KB")
        ),
      });
      const validatedData = textContentSchema.parse(req.body);

      const song = await storage.updateTextContent(req.params.id, validatedData.textContent);
      if (!song) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.json(song);
    } catch (error) {
      console.error("Error updating text content:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update text content" });
    }
  });

  // Delete a song
  app.delete("/api/songs/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteSong(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Song not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting song:", error);
      res.status(500).json({ error: "Failed to delete song" });
    }
  });

  // Get upload URL for object storage - returns both signed URL and permanent path
  app.post("/api/objects/upload", async (_req, res) => {
    try {
      const { uploadURL, objectPath } = await objectStorageService.getObjectEntityUploadURL();
      res.json({ uploadURL, objectPath });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Serve uploaded objects
  app.get("/objects/:objectPath(*)", async (req, res) => {
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(
        req.path
      );
      // Uploaded files use immutable uuid-based paths, so cache aggressively
      // (30 days) for instant re-opens of songs and audio.
      objectStorageService.downloadObject(objectFile, res, 2592000);
    } catch (error) {
      console.error("Error accessing object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
