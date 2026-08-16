import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, Maximize2, Trash2, ArrowLeft, Type, Maximize, Star, Play, Pause, Plus, Minus, RotateCcw, Space, Pencil, Save, X, Music, Upload, Loader2, User, Settings, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useMutation } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Song, DeviceType, DisplayPreferences } from "@shared/schema";
import { detectDeviceType, getDeviceLabel } from "@/lib/deviceDetection";
import mammoth from "mammoth";
import PitchShiftedAudio from "./PitchShiftedAudio";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// Comprehensive chord pattern that handles complex jazz chords
// Matches: A, Am, A7, Am7, Amaj7, Am7b5, Bm7flat5, C7M, Dm9, G#dim7, Bb/F, Cmaj7#11, etc.
const CHORD_REGEX = /^[A-G](#|b|♯|♭)?(m|M|maj|min|aug|dim|sus|add)?(2|4|5|6|7|9|11|13)?(M|maj|min|dim|aug)?(b5|#5|♭5|♯5|flat5|sharp5)?(b9|#9|♭9|♯9|#11|♯11|b13|♭13)?(\/(#|b)?[A-G](#|b)?)?$/i;

// Helper function to detect if a line is likely a chord line
function isChordLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  
  // Split by spaces and check what percentage are chords or empty
  const parts = line.split(/\s+/).filter(p => p.length > 0);
  if (parts.length === 0) return false;
  
  let chordCount = 0;
  for (const part of parts) {
    if (CHORD_REGEX.test(part)) {
      chordCount++;
    }
  }
  
  // If more than 50% of non-empty parts are chords, it's likely a chord line
  return chordCount / parts.length > 0.5;
}

// Character atom for rendering - each character with optional chord above
interface CharAtom {
  char: string;
  chord?: string;
  isSpace: boolean;
}

// Parse document text into structured lines with per-character chord mapping
function parseDocumentLines(text: string): Array<{ type: 'lyric' | 'text', content: string, atoms?: CharAtom[] }> {
  const lines = text.split('\n');
  const result: Array<{ type: 'lyric' | 'text', content: string, atoms?: CharAtom[] }> = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    const isChord = isChordLine(line);
    
    if (isChord) {
      // This is a chord line - look for the next non-empty line as lyrics
      let lyricLineIndex = i + 1;
      let lyricLine: string | null = null;
      
      // Skip empty lines to find the lyric line
      while (lyricLineIndex < lines.length) {
        if (lines[lyricLineIndex].trim()) {
          // Found a non-empty line
          // Check if it's another chord line or actual lyrics
          if (!isChordLine(lines[lyricLineIndex])) {
            lyricLine = lines[lyricLineIndex];
            break;
          } else {
            // It's another chord line, not lyrics
            break;
          }
        }
        lyricLineIndex++;
      }
      
      if (lyricLine) {
        // Extract chord positions by character index
        const chordMap = new Map<number, string>();
        let currentPos = 0;
        let maxChordEndPos = 0;
        const parts = line.split(/(\s+)/); // Split but keep whitespace
        
        for (const part of parts) {
          if (part.trim() && CHORD_REGEX.test(part.trim())) {
            chordMap.set(currentPos, part.trim());
            // Track the end position of this chord (position + chord length) to know how far to extend
            maxChordEndPos = Math.max(maxChordEndPos, currentPos + part.trim().length);
          }
          currentPos += part.length;
        }
        
        // Determine the required line length - extend to accommodate chords beyond lyric text
        // Add padding after the last chord to give it space to display
        const requiredLength = Math.max(lyricLine.length, maxChordEndPos + 2);
        
        // Convert lyric line to character atoms, extending with spaces if needed
        const atoms: CharAtom[] = [];
        for (let charIdx = 0; charIdx < requiredLength; charIdx++) {
          const char = charIdx < lyricLine.length ? lyricLine[charIdx] : ' ';
          atoms.push({
            char,
            chord: chordMap.get(charIdx),
            isSpace: char === ' '
          });
        }
        
        result.push({
          type: 'lyric',
          content: lyricLine,
          atoms
        });
        
        // Skip all lines up to and including the lyric line
        i = lyricLineIndex;
      } else {
        // Chord line without lyrics - render as regular text
        result.push({
          type: 'text',
          content: line
        });
      }
    } else {
      // Regular text line
      result.push({
        type: 'text',
        content: line
      });
    }
  }
  
  // Auto-detect and collapse excessive vertical spacing by removing consecutive empty lines
  // Keep at most one empty line between content sections
  const optimized: typeof result = [];
  let consecutiveEmpty = 0;
  
  for (const item of result) {
    const isEmpty = !item.content.trim();
    
    if (isEmpty) {
      consecutiveEmpty++;
      // Only keep the first empty line in a sequence (for section spacing)
      if (consecutiveEmpty === 1) {
        optimized.push(item);
      }
      // Skip additional consecutive empty lines to reduce vertical spacing
    } else {
      consecutiveEmpty = 0;
      optimized.push(item);
    }
  }
  
  return optimized;
}

interface SongViewerProps {
  song: Song;
  onDelete: (songId: string) => void;
  onToggleFavorite: (songId: string) => void;
  onBack: () => void;
}

// Helper to get device-specific settings with fallback to legacy values
function getDeviceSettings(song: Song, deviceType: DeviceType): { scrollSpeed: number; lineSpacing: number } {
  const prefs = (song.displayPreferences || {}) as DisplayPreferences;
  const devicePrefs = prefs[deviceType];
  
  if (devicePrefs) {
    return { scrollSpeed: devicePrefs.scrollSpeed, lineSpacing: devicePrefs.lineSpacing };
  }
  
  // Fallback to legacy values (stored as "desktop" baseline)
  return { scrollSpeed: song.scrollSpeed || 50, lineSpacing: song.lineSpacing || 13 };
}

export default function SongViewer({ song, onDelete, onToggleFavorite, onBack }: SongViewerProps) {
  const { toast } = useToast();
  
  // Detect device type once on mount and cache it - use useMemo to ensure consistent initialization
  const initialDeviceType = useMemo(() => detectDeviceType(), []);
  const [deviceType] = useState<DeviceType>(initialDeviceType);
  
  // Get initial settings based on the cached device type
  const initialSettings = useMemo(() => getDeviceSettings(song, initialDeviceType), [song.id, initialDeviceType]);
  
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [docText, setDocText] = useState<string>("");
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [docError, setDocError] = useState<string>("");
  const [textSize, setTextSize] = useState<number>(20);
  const [starBlink, setStarBlink] = useState<boolean>(false);
  const [scrollSpeed, setScrollSpeed] = useState<number>(initialSettings.scrollSpeed);
  const [isAutoScrolling, setIsAutoScrolling] = useState<boolean>(false);
  const [lineSpacing, setLineSpacing] = useState<number>(initialSettings.lineSpacing);
  const [transpose, setTranspose] = useState<number>(song.transpose || 0);
  const [audioGain, setAudioGain] = useState<number>(song.audioGain ?? 1.0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0); // Session-only, not persisted
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editedText, setEditedText] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [justSavedText, setJustSavedText] = useState<string | null>(null); // Track just-saved content
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [isEditingTitle, setIsEditingTitle] = useState<boolean>(false);
  const [editedTitle, setEditedTitle] = useState<string>(song.title);
  const [isEditingArtist, setIsEditingArtist] = useState<boolean>(false);
  const [editedArtist, setEditedArtist] = useState<string>(song.artist || "");
  const contentRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef<number | null>(null);
  const lastScrollTimeRef = useRef<number>(0);
  const scrollSpeedRef = useRef<number>(initialSettings.scrollSpeed);
  const accumulatedScrollRef = useRef<number>(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingAudio, setIsUploadingAudio] = useState<boolean>(false);
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false); // Track audio playback to hide toolbar buttons
  const [isUserScrolling, setIsUserScrolling] = useState<boolean>(false); // Track user scroll activity
  const scrollTimeoutRef = useRef<number | null>(null); // Debounce timeout for scroll inactivity

  // Unified compact mode: active during audio playback, auto-scroll, or manual scrolling
  const isCompactMode = isAudioPlaying || isAutoScrolling || isUserScrolling;
  
  // Mobile detection for collapsible controls
  const isMobileDevice = deviceType === 'phone';
  const [showMobileControls, setShowMobileControls] = useState(false);

  // Handle scroll activity detection with debounced reset
  const handleScrollActivity = useCallback(() => {
    setIsUserScrolling(true);
    
    // Clear existing timeout
    if (scrollTimeoutRef.current) {
      window.clearTimeout(scrollTimeoutRef.current);
    }
    
    // Reset after 4 seconds of inactivity
    scrollTimeoutRef.current = window.setTimeout(() => {
      setIsUserScrolling(false);
      scrollTimeoutRef.current = null;
    }, 4000);
  }, []);

  // Wake Lock API - prevents screen from dimming during song viewing
  const requestWakeLock = useCallback(async () => {
    if (!('wakeLock' in navigator)) {
      console.log('[WakeLock] API not supported');
      return false;
    }
    
    try {
      wakeLockRef.current = await navigator.wakeLock.request('screen');
      setWakeLockActive(true);
      console.log('[WakeLock] Screen wake lock acquired');
      
      wakeLockRef.current.addEventListener('release', () => {
        console.log('[WakeLock] Screen wake lock released');
        setWakeLockActive(false);
        wakeLockRef.current = null;
      });
      
      return true;
    } catch (err) {
      console.log('[WakeLock] Failed to acquire:', err);
      return false;
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release();
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, []);

  // Re-acquire wake lock when page becomes visible again
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && wakeLockActive) {
        await requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [wakeLockActive, requestWakeLock]);

  // Clean up wake lock when component unmounts
  useEffect(() => {
    return () => {
      releaseWakeLock();
    };
  }, [releaseWakeLock]);

  // Attach scroll listener to content area for compact mode detection
  useEffect(() => {
    const contentEl = contentRef.current;
    if (!contentEl) return;

    const onScroll = () => handleScrollActivity();
    const onTouchMove = () => handleScrollActivity();
    const onWheel = () => handleScrollActivity();

    contentEl.addEventListener('scroll', onScroll, { passive: true });
    contentEl.addEventListener('touchmove', onTouchMove, { passive: true });
    contentEl.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      contentEl.removeEventListener('scroll', onScroll);
      contentEl.removeEventListener('touchmove', onTouchMove);
      contentEl.removeEventListener('wheel', onWheel);
      if (scrollTimeoutRef.current) {
        window.clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [handleScrollActivity]);

  // Keep editedTitle and editedArtist in sync when song changes
  useEffect(() => {
    setEditedTitle(song.title);
    setIsEditingTitle(false);
    setEditedArtist(song.artist || "");
    setIsEditingArtist(false);
    setEditedTuning(song.tuning || "");
    setIsEditingTuning(false);
  }, [song.id, song.title, song.artist, song.tuning]);

  const [isEditingTuning, setIsEditingTuning] = useState(false);
  const [editedTuning, setEditedTuning] = useState(song.tuning || "");

  // Mutation for saving guitar type / tuning identifiers
  const saveMetadataMutation = useMutation({
    mutationFn: async (updates: { guitarType?: "acoustic" | "electric" | null; tuning?: string | null }) => {
      const response = await apiRequest("PATCH", `/api/songs/${song.id}`, updates);
      return response.json();
    },
    onSuccess: () => {
      setIsEditingTuning(false);
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
    },
    onError: (error) => {
      console.error("Failed to save song identifiers:", error);
    }
  });

  // Cycle guitar type: unset -> acoustic -> electric -> unset
  const cycleGuitarType = () => {
    const current = song.guitarType;
    const next = !current ? "acoustic" : current === "acoustic" ? "electric" : null;
    saveMetadataMutation.mutate({ guitarType: next as "acoustic" | "electric" | null });
  };

  const handleSaveTuning = () => {
    const trimmed = editedTuning.trim();
    if ((trimmed || null) !== (song.tuning || null)) {
      saveMetadataMutation.mutate({ tuning: trimmed || null });
    } else {
      setIsEditingTuning(false);
      setEditedTuning(song.tuning || "");
    }
  };

  const handleCancelTuningEdit = () => {
    setIsEditingTuning(false);
    setEditedTuning(song.tuning || "");
  };

  // Mutation for saving title
  const saveTitleMutation = useMutation({
    mutationFn: async (title: string) => {
      const response = await apiRequest("PATCH", `/api/songs/${song.id}`, { title });
      return response.json();
    },
    onSuccess: () => {
      setIsEditingTitle(false);
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
    },
    onError: (error) => {
      console.error("Failed to save title:", error);
    }
  });

  const handleSaveTitle = () => {
    const trimmed = editedTitle.trim();
    if (trimmed && trimmed !== song.title) {
      saveTitleMutation.mutate(trimmed);
    } else {
      setIsEditingTitle(false);
      setEditedTitle(song.title);
    }
  };

  const handleCancelTitleEdit = () => {
    setIsEditingTitle(false);
    setEditedTitle(song.title);
  };

  // Mutation for saving artist
  const saveArtistMutation = useMutation({
    mutationFn: async (artist: string | null) => {
      const response = await apiRequest("PATCH", `/api/songs/${song.id}/artist`, { artist });
      return response.json();
    },
    onSuccess: () => {
      setIsEditingArtist(false);
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
    },
    onError: (error) => {
      console.error("Failed to save artist:", error);
    }
  });

  const handleSaveArtist = () => {
    const trimmed = editedArtist.trim();
    const newArtist = trimmed || null;
    if (newArtist !== (song.artist || null)) {
      saveArtistMutation.mutate(newArtist);
    } else {
      setIsEditingArtist(false);
      setEditedArtist(song.artist || "");
    }
  };

  const handleCancelArtistEdit = () => {
    setIsEditingArtist(false);
    setEditedArtist(song.artist || "");
  };

  // Mutation for saving text content
  const saveTextContentMutation = useMutation({
    mutationFn: async (textContent: string) => {
      const response = await apiRequest("POST", `/api/songs/${song.id}/text-content`, { textContent });
      return response.json();
    },
    onSuccess: (savedSong) => {
      // Store the just-saved text to display immediately (before refetch completes)
      const newText = savedSong.textContent || "";
      setJustSavedText(newText);
      setDocText(newText);
      setIsEditing(false);
      setIsSaving(false);
      // Invalidate queries after updating local state
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
    },
    onError: (error) => {
      console.error("Failed to save text content:", error);
      setIsSaving(false);
    }
  });

  // Get the display text - justSavedText takes priority, then song.textContent, then parsed docx
  const displayText = justSavedText ?? song.textContent ?? docText;

  // Clear justSavedText when song.textContent catches up (refetch completed)
  useEffect(() => {
    if (justSavedText !== null && song.textContent === justSavedText) {
      setJustSavedText(null);
    }
  }, [song.textContent, justSavedText]);

  // Clear justSavedText when switching to a different song
  useEffect(() => {
    setJustSavedText(null);
  }, [song.id]);

  useEffect(() => {
    // If we have saved text content in the database, skip fetching the DOCX file
    // This avoids the CDN caching issues and ensures we use the edited version
    if (song.textContent) {
      setIsLoadingDoc(false);
      setDocError("");
      return;
    }

    if (song.fileType === "docx") {
      setIsLoadingDoc(true);
      setDocError("");
      setDocText("");

      // File URLs are immutable (uuid-based object paths), so allow browser
      // caching for instant re-opens instead of cache-busting every time.
      fetch(song.fileUrl)
        .then((response) => {
          if (!response.ok) {
            throw new Error("Failed to fetch document");
          }
          return response.arrayBuffer();
        })
        .then((arrayBuffer) => {
          const bytes = new Uint8Array(arrayBuffer);
          if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
            throw new Error(
              "Invalid Word document format. Please ensure you uploaded a valid .docx file."
            );
          }
          return mammoth.extractRawText({ arrayBuffer });
        })
        .then((result) => {
          setDocText(result.value);
          setIsLoadingDoc(false);
        })
        .catch((error) => {
          console.error("Error loading Word document:", error);
          const errorMessage =
            error.message ||
            "Failed to load Word document. The file may be corrupted or in an unsupported format.";
          setDocError(errorMessage);
          setIsLoadingDoc(false);
        });
    }
  }, [song.fileUrl, song.fileType, song.textContent]);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
    setNumPages(numPages);
    setPageNumber(1);
  }

  const handleZoomIn = () => setScale((prev) => Math.min(prev + 0.2, 2.5));
  const handleZoomOut = () => setScale((prev) => Math.max(prev - 0.2, 0.5));

  const handleStarClick = () => {
    setStarBlink(true);
    setTimeout(() => setStarBlink(false), 300);
    onToggleFavorite(song.id);
  };

  // Keep scrollSpeedRef in sync with scrollSpeed state
  useEffect(() => {
    scrollSpeedRef.current = scrollSpeed;
  }, [scrollSpeed]);

  // Auto-scroll logic
  const performAutoScroll = () => {
    const container = contentRef.current;
    if (!container || !isAutoScrolling) return;

    const currentTime = performance.now();
    const deltaTime = currentTime - lastScrollTimeRef.current;
    lastScrollTimeRef.current = currentTime;

    // Calculate scroll amount based on speed (pixels per second)
    const scrollAmount = (scrollSpeedRef.current * deltaTime) / 1000;
    
    // Accumulate fractional pixels for smooth low-speed scrolling
    accumulatedScrollRef.current += scrollAmount;
    
    // Only scroll when we have at least 1 whole pixel accumulated
    if (accumulatedScrollRef.current >= 1) {
      const pixelsToScroll = Math.floor(accumulatedScrollRef.current);
      container.scrollTop += pixelsToScroll;
      accumulatedScrollRef.current -= pixelsToScroll;
    }

    // Continue animation
    autoScrollRef.current = requestAnimationFrame(performAutoScroll);
  };

  // Start/stop auto-scroll
  const toggleAutoScroll = async () => {
    if (isAutoScrolling) {
      // Stop scrolling
      if (autoScrollRef.current) {
        cancelAnimationFrame(autoScrollRef.current);
        autoScrollRef.current = null;
      }
      setIsAutoScrolling(false);
      accumulatedScrollRef.current = 0; // Reset accumulator
    } else {
      // Start scrolling - also request wake lock to prevent screen dimming
      await requestWakeLock();
      lastScrollTimeRef.current = performance.now();
      accumulatedScrollRef.current = 0; // Reset accumulator
      setIsAutoScrolling(true);
    }
  };

  // Adjust scroll speed
  const adjustScrollSpeed = (delta: number) => {
    const newSpeed = Math.max(10, Math.min(200, scrollSpeed + delta));
    setScrollSpeed(newSpeed);
    saveScrollSpeed(newSpeed);
  };

  // Reset to 50 (default speed)
  const resetToDefaultSpeed = () => {
    setScrollSpeed(50);
    saveScrollSpeed(50);
  };

  // Save scroll speed to database (device-specific)
  const saveScrollSpeed = async (speed: number) => {
    try {
      await apiRequest("POST", `/api/songs/${song.id}/display-preferences`, {
        deviceType,
        scrollSpeed: speed,
        lineSpacing,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
    } catch (error) {
      console.error("Failed to save scroll speed:", error);
    }
  };

  // Adjust line spacing
  const adjustLineSpacing = (delta: number) => {
    const newSpacing = Math.max(8, Math.min(30, lineSpacing + delta));
    setLineSpacing(newSpacing);
    saveLineSpacing(newSpacing);
  };

  // Save line spacing to database (device-specific)
  const saveLineSpacing = async (spacing: number) => {
    try {
      await apiRequest("POST", `/api/songs/${song.id}/display-preferences`, {
        deviceType,
        scrollSpeed,
        lineSpacing: spacing,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
    } catch (error) {
      console.error("Failed to save line spacing:", error);
    }
  };

  // Handle transpose change from audio player
  const handleTransposeChange = useCallback((newTranspose: number) => {
    setTranspose(newTranspose);
    saveTranspose(newTranspose);
  }, [song.id]);

  // Save transpose to database
  const saveTranspose = async (semitones: number) => {
    try {
      await apiRequest("POST", `/api/songs/${song.id}/transpose`, {
        transpose: semitones,
      });
      // Invalidate the songs cache so the transpose value is remembered
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
    } catch (error) {
      console.error("Failed to save transpose:", error);
    }
  };

  // Handle audio gain change from audio player
  const handleAudioGainChange = useCallback((newGain: number) => {
    setAudioGain(newGain);
    saveAudioGain(newGain);
  }, [song.id]);

  // Save audio gain to database
  const saveAudioGain = async (gain: number) => {
    try {
      await apiRequest("POST", `/api/songs/${song.id}/audio-gain`, {
        audioGain: gain,
      });
      // Invalidate the songs cache so the audio gain is remembered
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
    } catch (error) {
      console.error("Failed to save audio gain:", error);
    }
  };

  // Upload backing track for songs without audio
  const uploadBackingTrackMutation = useMutation({
    mutationFn: async (audioFile: File) => {
      setIsUploadingAudio(true);
      
      // Get upload URL
      const uploadResponse = await apiRequest("POST", "/api/objects/upload");
      const { uploadURL, objectPath } = await uploadResponse.json();

      // Upload file to object storage
      const fileUploadResponse = await fetch(uploadURL, {
        method: "PUT",
        body: audioFile,
        headers: { "Content-Type": audioFile.type },
      });

      if (!fileUploadResponse.ok) {
        throw new Error("Failed to upload audio file");
      }

      // Get file extension
      const extension = audioFile.name.split('.').pop()?.toLowerCase() || "mp3";

      // Update song with new audio
      const response = await apiRequest("POST", `/api/songs/${song.id}/replace-audio`, {
        audioObjectPath: objectPath,
        audioFileName: audioFile.name,
        audioFileType: extension,
      });
      
      return response.json();
    },
    onSuccess: () => {
      setIsUploadingAudio(false);
      // Clear file input to allow re-uploading same file
      if (audioInputRef.current) {
        audioInputRef.current.value = "";
      }
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
      toast({
        title: "Backing track added",
        description: "Your audio file has been uploaded successfully.",
      });
    },
    onError: (error) => {
      setIsUploadingAudio(false);
      console.error("Failed to upload backing track:", error);
      toast({
        title: "Upload failed",
        description: "Failed to upload backing track. Please try again.",
        variant: "destructive",
      });
    }
  });

  const handleAudioFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const ALLOWED_AUDIO_TYPES = [
        "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav",
        "audio/mp4", "audio/x-m4a", "audio/ogg"
      ];
      if (ALLOWED_AUDIO_TYPES.includes(file.type)) {
        uploadBackingTrackMutation.mutate(file);
      }
    }
    // Reset input
    if (audioInputRef.current) {
      audioInputRef.current.value = "";
    }
  };

  // Remove backing track mutation
  const removeBackingTrackMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("DELETE", `/api/songs/${song.id}/audio`);
      if (!response.ok) {
        throw new Error("Failed to remove backing track");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/songs", song.id] });
      toast({
        title: "Backing track removed",
        description: "You can now add a different audio file.",
      });
    },
    onError: (error) => {
      console.error("Failed to remove backing track:", error);
      toast({
        title: "Error",
        description: "Failed to remove backing track. Please try again.",
        variant: "destructive",
      });
    }
  });

  // Handle audio play - start auto-scroll and request wake lock
  const handleAudioPlay = useCallback(async () => {
    // Request wake lock to prevent screen from dimming during playback
    await requestWakeLock();
    setIsAudioPlaying(true); // Track that audio is playing
    if (!isAutoScrolling) {
      lastScrollTimeRef.current = performance.now();
      accumulatedScrollRef.current = 0;
      setIsAutoScrolling(true);
    }
  }, [isAutoScrolling, requestWakeLock]);

  // Handle audio pause - stop auto-scroll
  const handleAudioPause = useCallback(() => {
    setIsAudioPlaying(false); // Track that audio is paused
    if (isAutoScrolling) {
      setIsAutoScrolling(false);
      if (autoScrollRef.current) {
        cancelAnimationFrame(autoScrollRef.current);
        autoScrollRef.current = null;
      }
      accumulatedScrollRef.current = 0;
    }
  }, [isAutoScrolling]);

  // Effect to handle auto-scroll animation
  useEffect(() => {
    if (isAutoScrolling) {
      lastScrollTimeRef.current = performance.now();
      autoScrollRef.current = requestAnimationFrame(performAutoScroll);
    }
    return () => {
      if (autoScrollRef.current) {
        cancelAnimationFrame(autoScrollRef.current);
      }
    };
  }, [isAutoScrolling, scrollSpeed]);

  // Stop auto-scroll when user manually scrolls
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;

    const handleManualScroll = () => {
      if (isAutoScrolling) {
        setIsAutoScrolling(false);
        if (autoScrollRef.current) {
          cancelAnimationFrame(autoScrollRef.current);
          autoScrollRef.current = null;
        }
      }
    };

    container.addEventListener('wheel', handleManualScroll);
    container.addEventListener('touchmove', handleManualScroll);

    return () => {
      container.removeEventListener('wheel', handleManualScroll);
      container.removeEventListener('touchmove', handleManualScroll);
    };
  }, [isAutoScrolling, song.id, song.fileType]);

  if (song.fileType === "docx") {
    return (
      <div className="flex flex-col h-full">
        {/* Audio player with pitch shifting - shown at top if backing track exists */}
        {song.audioFileUrl ? (
          <>
            <input
              type="file"
              ref={audioInputRef}
              onChange={handleAudioFileSelect}
              accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg"
              className="hidden"
              data-testid="input-replace-backing-track"
            />
            <PitchShiftedAudio
              src={song.audioFileUrl}
              transpose={transpose}
              fineTune={song.fineTune ?? 0}
              audioGain={audioGain}
              playbackSpeed={playbackSpeed}
              onPlay={handleAudioPlay}
              onPause={handleAudioPause}
              onTransposeChange={handleTransposeChange}
              onAudioGainChange={handleAudioGainChange}
              onPlaybackSpeedChange={setPlaybackSpeed}
              songId={song.id}
              songTitle={song.title}
              onReplaceAudio={() => audioInputRef.current?.click()}
              onRemoveAudio={() => removeBackingTrackMutation.mutate()}
              isUploadingAudio={isUploadingAudio}
              isRemovingAudio={removeBackingTrackMutation.isPending}
              isMobile={isMobileDevice}
            />
          </>
        ) : (
          <div className="px-4 py-3 border-b border-border bg-muted/30">
            <input
              type="file"
              ref={audioInputRef}
              onChange={handleAudioFileSelect}
              accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg"
              className="hidden"
              data-testid="input-backing-track"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => audioInputRef.current?.click()}
              disabled={isUploadingAudio}
              data-testid="button-add-backing-track"
            >
              {isUploadingAudio ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Music className="h-4 w-4 mr-2" />
                  Add Backing Track
                </>
              )}
            </Button>
          </div>
        )}

        {/* Header with conditional compact mode during scrolling/playback */}
        <div className={`px-4 md:px-6 border-b border-border bg-card ${isCompactMode || isMobileDevice ? 'py-1.5' : 'py-4'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Button
                size="icon"
                variant="ghost"
                onClick={onBack}
                data-testid="button-back"
                title="Back to song list"
                className="flex-shrink-0"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              
              <div className="min-w-0">
                {isEditingTitle ? (
                  <div className="flex items-center gap-2">
                    <Input
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveTitle();
                        if (e.key === 'Escape') handleCancelTitleEdit();
                      }}
                      className="h-8 text-lg font-semibold"
                      autoFocus
                      data-testid="input-edit-title"
                    />
                    <Button size="icon" variant="ghost" onClick={handleSaveTitle} disabled={saveTitleMutation.isPending} data-testid="button-save-title">
                      <Save className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={handleCancelTitleEdit} data-testid="button-cancel-title">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <h2 className={`font-semibold truncate ${isCompactMode || isMobileDevice ? 'text-sm' : 'text-lg'}`} data-testid="text-song-title">
                      {song.title}
                    </h2>
                    {!isCompactMode && !isMobileDevice && (
                      <Button size="icon" variant="ghost" onClick={() => setIsEditingTitle(true)} className="h-6 w-6 flex-shrink-0" data-testid="button-edit-title" title="Edit title">
                        <Pencil className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                )}
                {!isCompactMode && !isMobileDevice && (
                  <div className="flex items-center gap-1">
                    {isEditingArtist ? (
                      <div className="flex items-center gap-2">
                        <User className="h-3 w-3 text-muted-foreground" />
                        <Input value={editedArtist} onChange={(e) => setEditedArtist(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleSaveArtist(); if (e.key === 'Escape') handleCancelArtistEdit(); }} className="h-6 text-sm w-40" placeholder="Artist name" autoFocus data-testid="input-edit-artist" />
                        <Button size="icon" variant="ghost" onClick={handleSaveArtist} disabled={saveArtistMutation.isPending} className="h-6 w-6" data-testid="button-save-artist"><Save className="h-3 w-3" /></Button>
                        <Button size="icon" variant="ghost" onClick={handleCancelArtistEdit} className="h-6 w-6" data-testid="button-cancel-artist"><X className="h-3 w-3" /></Button>
                      </div>
                    ) : (
                      <button onClick={() => setIsEditingArtist(true)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="button-edit-artist" title={song.artist ? "Edit artist" : "Add artist"}>
                        <User className="h-3 w-3" /><span>{song.artist || "Add artist"}</span><Pencil className="h-3 w-3 opacity-50" />
                      </button>
                    )}
                  </div>
                )}
                {!isCompactMode && !isMobileDevice && (
                  <div className="flex items-center gap-2 mt-0.5">
                    <button
                      onClick={cycleGuitarType}
                      disabled={saveMetadataMutation.isPending}
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded transition-colors ${
                        song.guitarType === "acoustic"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                          : song.guitarType === "electric"
                          ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                          : "bg-muted text-muted-foreground"
                      }`}
                      data-testid="button-guitar-type"
                      title="Click to change: Acoustic / Electric / unset"
                    >
                      {song.guitarType === "acoustic" ? "Acoustic" : song.guitarType === "electric" ? "Electric" : "Guitar?"}
                    </button>
                    {isEditingTuning ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editedTuning}
                          onChange={(e) => setEditedTuning(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveTuning();
                            if (e.key === 'Escape') handleCancelTuningEdit();
                          }}
                          className="h-6 text-xs w-32"
                          placeholder="e.g. Drop D"
                          autoFocus
                          data-testid="input-edit-tuning"
                        />
                        <Button size="icon" variant="ghost" onClick={handleSaveTuning} disabled={saveMetadataMutation.isPending} className="h-6 w-6" data-testid="button-save-tuning"><Save className="h-3 w-3" /></Button>
                        <Button size="icon" variant="ghost" onClick={handleCancelTuningEdit} className="h-6 w-6" data-testid="button-cancel-tuning"><X className="h-3 w-3" /></Button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setIsEditingTuning(true)}
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded transition-colors ${
                          song.tuning
                            ? "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                        data-testid="button-edit-tuning"
                        title={song.tuning ? `Special tuning: ${song.tuning} (click to edit)` : "Standard tuning (click to set a special tuning)"}
                      >
                        {song.tuning || "Standard"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Mobile: toggle button for controls */}
            {isMobileDevice ? (
              <div className="flex items-center gap-1 flex-shrink-0">
                <Button
                  size="icon"
                  variant="outline"
                  onClick={toggleAutoScroll}
                  data-testid="button-auto-scroll-toggle-mobile"
                  className={isAutoScrolling ? "bg-primary text-primary-foreground" : ""}
                >
                  {isAutoScrolling ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                <Button
                  size="icon"
                  variant={showMobileControls ? "default" : "outline"}
                  onClick={() => setShowMobileControls(!showMobileControls)}
                  data-testid="button-toggle-mobile-controls"
                  title="Show/hide controls"
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                {/* Auto-scroll controls */}
                <div className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={toggleAutoScroll}
                    data-testid="button-auto-scroll-toggle"
                    title={isAutoScrolling ? "Pause auto-scroll" : "Start auto-scroll"}
                    className={isAutoScrolling ? "bg-primary text-primary-foreground" : ""}
                  >
                    {isAutoScrolling ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>
                  
                  <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(-5)} disabled={scrollSpeed <= 10} data-testid="button-scroll-slower" title="Slower scroll">
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Badge variant="secondary" className="px-2 min-w-[3rem] justify-center" data-testid="text-scroll-speed">{scrollSpeed}</Badge>
                  <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(5)} disabled={scrollSpeed >= 200} data-testid="button-scroll-faster" title="Faster scroll">
                    <Plus className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="outline" onClick={resetToDefaultSpeed} data-testid="button-reset-scroll-speed" title="Reset to default speed">
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>

                <div className="h-6 w-px bg-border" />

                {/* Line spacing controls */}
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="outline" onClick={() => adjustLineSpacing(-1)} disabled={lineSpacing <= 8} data-testid="button-spacing-decrease" title="Less spacing">
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Badge variant="secondary" className="px-2 min-w-[3rem] justify-center" data-testid="text-line-spacing">{(lineSpacing / 10).toFixed(1)}</Badge>
                  <Button size="icon" variant="outline" onClick={() => adjustLineSpacing(1)} disabled={lineSpacing >= 30} data-testid="button-spacing-increase" title="More spacing">
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>

                <div className="h-6 w-px bg-border" />
                
                <Button size="icon" variant="outline" asChild data-testid="button-download-doc">
                  <a href={song.fileUrl} download={song.fileName}><Download className="h-4 w-4" /></a>
                </Button>

                {!isCompactMode && (
                  <>
                    <Button size="icon" variant="outline" onClick={() => { setEditedText(displayText); setIsEditing(true); }} data-testid="button-edit-text" title="Edit text content">
                      <Pencil className="h-4 w-4" />
                    </Button>

                <Button
                  size="icon"
                  variant="outline"
                  onClick={handleStarClick}
                  data-testid="button-toggle-favorite"
                  className={`${song.isFavorite ? "border-red-500" : ""} ${starBlink ? "animate-pulse" : ""}`}
                >
                  <Star className={`h-4 w-4 ${song.isFavorite ? "fill-current text-red-500" : ""} ${starBlink ? "scale-125" : ""} transition-transform duration-150`} />
                </Button>
                
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="icon"
                      variant="outline"
                      data-testid="button-delete-song"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete Song</AlertDialogTitle>
                      <AlertDialogDescription>
                        Are you sure you want to delete "{song.title}"? This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => onDelete(song.id)}
                        data-testid="button-confirm-delete"
                        className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2"
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
            )}
          </div>

          {/* Mobile expanded controls panel */}
          {isMobileDevice && showMobileControls && (
            <div className="flex flex-wrap items-center gap-2 pt-2 mt-2 border-t border-border">
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground">Scroll:</span>
                <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(-5)} disabled={scrollSpeed <= 10} data-testid="button-scroll-slower-mobile" className="h-7 w-7">
                  <Minus className="h-3 w-3" />
                </Button>
                <Badge variant="secondary" className="px-1.5 text-xs min-w-[2rem] justify-center" data-testid="text-scroll-speed-mobile">{scrollSpeed}</Badge>
                <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(5)} disabled={scrollSpeed >= 200} data-testid="button-scroll-faster-mobile" className="h-7 w-7">
                  <Plus className="h-3 w-3" />
                </Button>
                <Button size="icon" variant="outline" onClick={resetToDefaultSpeed} data-testid="button-reset-scroll-mobile" className="h-7 w-7">
                  <RotateCcw className="h-3 w-3" />
                </Button>
              </div>
              <div className="h-5 w-px bg-border" />
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground">Spacing:</span>
                <Button size="icon" variant="outline" onClick={() => adjustLineSpacing(-1)} disabled={lineSpacing <= 8} data-testid="button-spacing-decrease-mobile" className="h-7 w-7">
                  <Minus className="h-3 w-3" />
                </Button>
                <Badge variant="secondary" className="px-1.5 text-xs min-w-[2rem] justify-center" data-testid="text-line-spacing-mobile">{(lineSpacing / 10).toFixed(1)}</Badge>
                <Button size="icon" variant="outline" onClick={() => adjustLineSpacing(1)} disabled={lineSpacing >= 30} data-testid="button-spacing-increase-mobile" className="h-7 w-7">
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
              <div className="h-5 w-px bg-border" />
              <div className="flex items-center gap-1">
                <Button size="icon" variant="outline" asChild className="h-7 w-7" data-testid="button-download-doc-mobile">
                  <a href={song.fileUrl} download={song.fileName}><Download className="h-3 w-3" /></a>
                </Button>
                <Button size="icon" variant="outline" onClick={() => { setEditedText(displayText); setIsEditing(true); }} data-testid="button-edit-text-mobile" className="h-7 w-7">
                  <Pencil className="h-3 w-3" />
                </Button>
                <Button size="icon" variant="outline" onClick={handleStarClick} data-testid="button-toggle-favorite-mobile" className={`h-7 w-7 ${song.isFavorite ? "border-red-500" : ""}`}>
                  <Star className={`h-3 w-3 ${song.isFavorite ? "fill-current text-red-500" : ""}`} />
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="icon" variant="outline" data-testid="button-delete-song-mobile" className="h-7 w-7">
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete Song</AlertDialogTitle>
                      <AlertDialogDescription>Are you sure you want to delete "{song.title}"? This action cannot be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel data-testid="button-cancel-delete-mobile">Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => onDelete(song.id)} data-testid="button-confirm-delete-mobile" className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2">Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <div className="h-5 w-px bg-border" />
              {/* Guitar type and tuning controls */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  onClick={cycleGuitarType}
                  disabled={saveMetadataMutation.isPending}
                  className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${
                    song.guitarType === "acoustic"
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                      : song.guitarType === "electric"
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                      : "bg-muted text-muted-foreground"
                  }`}
                  data-testid="button-guitar-type-mobile"
                  title="Tap to change: Acoustic / Electric / unset"
                >
                  {song.guitarType === "acoustic" ? "Acoustic" : song.guitarType === "electric" ? "Electric" : "Guitar?"}
                </button>
                {isEditingTuning ? (
                  <div className="flex items-center gap-1">
                    <Input
                      value={editedTuning}
                      onChange={(e) => setEditedTuning(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveTuning();
                        if (e.key === 'Escape') handleCancelTuningEdit();
                      }}
                      className="h-7 text-xs w-28"
                      placeholder="e.g. Drop D"
                      autoFocus
                      data-testid="input-edit-tuning-mobile"
                    />
                    <Button size="icon" variant="ghost" onClick={handleSaveTuning} disabled={saveMetadataMutation.isPending} className="h-7 w-7" data-testid="button-save-tuning-mobile"><Save className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" onClick={handleCancelTuningEdit} className="h-7 w-7" data-testid="button-cancel-tuning-mobile"><X className="h-3 w-3" /></Button>
                  </div>
                ) : (
                  <button
                    onClick={() => setIsEditingTuning(true)}
                    className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${
                      song.tuning
                        ? "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300"
                        : "bg-muted text-muted-foreground"
                    }`}
                    data-testid="button-edit-tuning-mobile"
                    title={song.tuning ? `Tuning: ${song.tuning} (tap to edit)` : "Standard tuning (tap to set)"}
                  >
                    {song.tuning || "Standard"}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div ref={contentRef} className="flex-1 overflow-auto bg-muted/30 p-6">
          {isEditing ? (
            <div className="flex flex-col h-full gap-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Edit the song text directly. Changes will be saved and bypass any file caching issues.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setIsEditing(false)}
                    disabled={isSaving}
                    data-testid="button-cancel-edit"
                  >
                    <X className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      setIsSaving(true);
                      saveTextContentMutation.mutate(editedText);
                    }}
                    disabled={isSaving}
                    data-testid="button-save-text"
                  >
                    <Save className="h-4 w-4 mr-2" />
                    {isSaving ? "Saving..." : "Save"}
                  </Button>
                </div>
              </div>
              <Textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                className="flex-1 font-mono text-sm resize-none min-h-[300px]"
                placeholder="Paste or type your song lyrics and chords here..."
                data-testid="textarea-edit-content"
              />
            </div>
          ) : isLoadingDoc && !song.textContent ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-muted-foreground">Loading Word document...</p>
            </div>
          ) : docError && !song.textContent ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <p className="text-destructive text-center max-w-md">{docError}</p>
              <Button asChild variant="outline">
                <a href={song.fileUrl} download={song.fileName}>
                  <Download className="h-4 w-4 mr-2" />
                  Download File
                </a>
              </Button>
            </div>
          ) : !displayText ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <p className="text-muted-foreground text-center max-w-md">
                The document appears to be empty or could not be converted.
              </p>
              <Button asChild variant="outline">
                <a href={song.fileUrl} download={song.fileName}>
                  <Download className="h-4 w-4 mr-2" />
                  Download File
                </a>
              </Button>
            </div>
          ) : (
            <div 
              className="w-full max-w-full bg-white shadow-lg p-4 md:p-8"
            >
              <div
                className="font-mono dark:text-gray-900"
                style={{ fontSize: `${textSize}px`, lineHeight: `${lineSpacing / 10}` }}
                data-testid="doc-content"
              >
                {parseDocumentLines(displayText).map((line, lineIndex) => {
                  if (line.type === 'lyric' && line.atoms && line.atoms.length > 0) {
                    // Calculate space needed for chords above (chord font size + line height + minimal margin)
                    const chordHeight = Math.max(12, textSize - 2) * 1.2 + 2;
                    
                    // Render lyric line with per-character chord mapping
                    return (
                      <div 
                        key={lineIndex} 
                        className="flex flex-wrap mb-0.5" 
                        style={{ 
                          gap: '0'
                        }}
                      >
                        {line.atoms.map((atom, atomIndex) => (
                          <div
                            key={atomIndex}
                            className="inline-flex flex-col items-start"
                            style={{ 
                              width: '1ch',
                              flex: '0 0 1ch',
                              position: 'relative',
                              whiteSpace: 'pre',
                              paddingTop: `${chordHeight}px`
                            }}
                          >
                            {/* Chord above character - positioned absolutely so it doesn't affect column width */}
                            {atom.chord && (
                              <div 
                                className="text-blue-600 font-semibold whitespace-nowrap absolute"
                                style={{ 
                                  fontSize: `${Math.max(12, textSize - 2)}px`,
                                  lineHeight: '1.2',
                                  top: `${chordHeight - (Math.max(12, textSize - 2) * 1.2 + 2)}px`,
                                  left: '0'
                                }}
                              >
                                {atom.chord}
                              </div>
                            )}
                            {/* Character - render space as nbsp to maintain width */}
                            <div>
                              {atom.isSpace ? '\u00A0' : atom.char}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  } else {
                    // Regular text line (section headers, empty lines, etc.)
                    return (
                      <div key={lineIndex} className="whitespace-pre-wrap break-words mb-0.5">
                        {line.content || '\u00A0'}
                      </div>
                    );
                  }
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Audio player with pitch shifting - shown at top if backing track exists */}
      {song.audioFileUrl ? (
        <>
          <input
            type="file"
            ref={audioInputRef}
            onChange={handleAudioFileSelect}
            accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg"
            className="hidden"
            data-testid="input-replace-backing-track-pdf"
          />
          <PitchShiftedAudio
            src={song.audioFileUrl}
            transpose={transpose}
            fineTune={song.fineTune ?? 0}
            audioGain={audioGain}
            playbackSpeed={playbackSpeed}
            onPlay={handleAudioPlay}
            onPause={handleAudioPause}
            onTransposeChange={handleTransposeChange}
            onAudioGainChange={handleAudioGainChange}
            onPlaybackSpeedChange={setPlaybackSpeed}
            songId={song.id}
            songTitle={song.title}
            onReplaceAudio={() => audioInputRef.current?.click()}
            onRemoveAudio={() => removeBackingTrackMutation.mutate()}
            isUploadingAudio={isUploadingAudio}
            isRemovingAudio={removeBackingTrackMutation.isPending}
            isMobile={isMobileDevice}
          />
        </>
      ) : (
        <div className="px-4 py-3 border-b border-border bg-muted/30">
          <input
            type="file"
            ref={audioInputRef}
            onChange={handleAudioFileSelect}
            accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg"
            className="hidden"
            data-testid="input-backing-track-pdf"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => audioInputRef.current?.click()}
            disabled={isUploadingAudio}
            data-testid="button-add-backing-track-pdf"
          >
            {isUploadingAudio ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <Music className="h-4 w-4 mr-2" />
                Add Backing Track
              </>
            )}
          </Button>
        </div>
      )}

      {/* Header with conditional compact mode during scrolling/playback */}
      <div className={`px-4 md:px-6 border-b border-border bg-card ${isCompactMode || isMobileDevice ? 'py-1.5' : 'py-4'}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Button size="icon" variant="ghost" onClick={onBack} data-testid="button-back" title="Back to song list" className="flex-shrink-0">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            
            <div className="min-w-0">
              {isEditingTitle ? (
                <div className="flex items-center gap-2">
                  <Input value={editedTitle} onChange={(e) => setEditedTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleSaveTitle(); if (e.key === 'Escape') handleCancelTitleEdit(); }} className="h-8 text-lg font-semibold" autoFocus data-testid="input-edit-title" />
                  <Button size="icon" variant="ghost" onClick={handleSaveTitle} disabled={saveTitleMutation.isPending} data-testid="button-save-title"><Save className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" onClick={handleCancelTitleEdit} data-testid="button-cancel-title"><X className="h-4 w-4" /></Button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <h2 className={`font-semibold truncate ${isCompactMode || isMobileDevice ? 'text-sm' : 'text-lg'}`} data-testid="text-song-title">{song.title}</h2>
                  {!isCompactMode && !isMobileDevice && (
                    <Button size="icon" variant="ghost" onClick={() => setIsEditingTitle(true)} className="h-6 w-6 flex-shrink-0" data-testid="button-edit-title" title="Edit title"><Pencil className="h-3 w-3" /></Button>
                  )}
                </div>
              )}
              {!isCompactMode && !isMobileDevice && (
                <div className="flex items-center gap-1">
                  {isEditingArtist ? (
                    <div className="flex items-center gap-2">
                      <User className="h-3 w-3 text-muted-foreground" />
                      <Input value={editedArtist} onChange={(e) => setEditedArtist(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleSaveArtist(); if (e.key === 'Escape') handleCancelArtistEdit(); }} className="h-6 text-sm w-40" placeholder="Artist name" autoFocus data-testid="input-edit-artist" />
                      <Button size="icon" variant="ghost" onClick={handleSaveArtist} disabled={saveArtistMutation.isPending} className="h-6 w-6" data-testid="button-save-artist"><Save className="h-3 w-3" /></Button>
                      <Button size="icon" variant="ghost" onClick={handleCancelArtistEdit} className="h-6 w-6" data-testid="button-cancel-artist"><X className="h-3 w-3" /></Button>
                    </div>
                  ) : (
                    <button onClick={() => setIsEditingArtist(true)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="button-edit-artist" title={song.artist ? "Edit artist" : "Add artist"}>
                      <User className="h-3 w-3" /><span>{song.artist || "Add artist"}</span><Pencil className="h-3 w-3 opacity-50" />
                    </button>
                  )}
                </div>
              )}
              {!isCompactMode && !isMobileDevice && (
                <p className="text-sm text-muted-foreground">Page {pageNumber} of {numPages}</p>
              )}
            </div>
          </div>

          {/* Mobile: toggle button for controls */}
          {isMobileDevice ? (
            <div className="flex items-center gap-1 flex-shrink-0">
              <Button size="icon" variant="outline" onClick={toggleAutoScroll} data-testid="button-auto-scroll-toggle-mobile" className={isAutoScrolling ? "bg-primary text-primary-foreground" : ""}>
                {isAutoScrolling ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button size="icon" variant={showMobileControls ? "default" : "outline"} onClick={() => setShowMobileControls(!showMobileControls)} data-testid="button-toggle-mobile-controls-pdf" title="Show/hide controls">
                <Settings className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button size="icon" variant="outline" onClick={handleZoomOut} disabled={scale <= 0.5} data-testid="button-zoom-out"><ZoomOut className="h-4 w-4" /></Button>
              <Button size="icon" variant="outline" onClick={handleZoomIn} disabled={scale >= 2.5} data-testid="button-zoom-in"><ZoomIn className="h-4 w-4" /></Button>
              <div className="h-6 w-px bg-border mx-2" />
              <Button size="icon" variant="outline" onClick={toggleAutoScroll} data-testid="button-auto-scroll-toggle" title={isAutoScrolling ? "Pause auto-scroll" : "Start auto-scroll"} className={isAutoScrolling ? "bg-primary text-primary-foreground" : ""}>
                {isAutoScrolling ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(-5)} disabled={scrollSpeed <= 10} data-testid="button-scroll-slower" title="Slower"><Minus className="h-4 w-4" /></Button>
              <Badge variant="secondary" className="px-2 min-w-[3rem] justify-center" data-testid="text-scroll-speed">{scrollSpeed}</Badge>
              <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(5)} disabled={scrollSpeed >= 200} data-testid="button-scroll-faster" title="Faster"><Plus className="h-4 w-4" /></Button>
              <Button size="icon" variant="outline" onClick={resetToDefaultSpeed} data-testid="button-reset-scroll-speed" title="Reset to default speed"><RotateCcw className="h-4 w-4" /></Button>
              <div className="h-6 w-px bg-border mx-2" />
              <Button size="icon" variant="outline" onClick={() => window.open(song.fileUrl, "_blank")} data-testid="button-fullscreen"><Maximize2 className="h-4 w-4" /></Button>
              <Button size="icon" variant="outline" asChild data-testid="button-download-pdf"><a href={song.fileUrl} download={song.fileName}><Download className="h-4 w-4" /></a></Button>
              {!isCompactMode && (
                <>
                  <Button size="icon" variant="outline" onClick={handleStarClick} data-testid="button-toggle-favorite" className={`${song.isFavorite ? "border-red-500" : ""} ${starBlink ? "animate-pulse" : ""}`}>
                    <Star className={`h-4 w-4 ${song.isFavorite ? "fill-current text-red-500" : ""} ${starBlink ? "scale-125" : ""} transition-transform duration-150`} />
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button size="icon" variant="outline" data-testid="button-delete-song"><Trash2 className="h-4 w-4" /></Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>Delete Song</AlertDialogTitle><AlertDialogDescription>Are you sure you want to delete "{song.title}"? This action cannot be undone.</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel><AlertDialogAction onClick={() => onDelete(song.id)} data-testid="button-confirm-delete" className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2">Delete</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}
            </div>
          )}
        </div>

        {/* Mobile expanded controls panel for PDF */}
        {isMobileDevice && showMobileControls && (
          <div className="flex flex-wrap items-center gap-2 pt-2 mt-2 border-t border-border">
            <div className="flex items-center gap-1">
              <span className="text-xs text-muted-foreground">Scroll:</span>
              <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(-5)} disabled={scrollSpeed <= 10} className="h-7 w-7"><Minus className="h-3 w-3" /></Button>
              <Badge variant="secondary" className="px-1.5 text-xs min-w-[2rem] justify-center">{scrollSpeed}</Badge>
              <Button size="icon" variant="outline" onClick={() => adjustScrollSpeed(5)} disabled={scrollSpeed >= 200} className="h-7 w-7"><Plus className="h-3 w-3" /></Button>
              <Button size="icon" variant="outline" onClick={resetToDefaultSpeed} className="h-7 w-7"><RotateCcw className="h-3 w-3" /></Button>
            </div>
            <div className="h-5 w-px bg-border" />
            <div className="flex items-center gap-1">
              <span className="text-xs text-muted-foreground">Zoom:</span>
              <Button size="icon" variant="outline" onClick={handleZoomOut} disabled={scale <= 0.5} className="h-7 w-7"><ZoomOut className="h-3 w-3" /></Button>
              <Button size="icon" variant="outline" onClick={handleZoomIn} disabled={scale >= 2.5} className="h-7 w-7"><ZoomIn className="h-3 w-3" /></Button>
            </div>
            <div className="h-5 w-px bg-border" />
            <div className="flex items-center gap-1">
              <Button size="icon" variant="outline" onClick={() => window.open(song.fileUrl, "_blank")} className="h-7 w-7"><Maximize2 className="h-3 w-3" /></Button>
              <Button size="icon" variant="outline" asChild className="h-7 w-7"><a href={song.fileUrl} download={song.fileName}><Download className="h-3 w-3" /></a></Button>
              <Button size="icon" variant="outline" onClick={handleStarClick} className={`h-7 w-7 ${song.isFavorite ? "border-red-500" : ""}`}>
                <Star className={`h-3 w-3 ${song.isFavorite ? "fill-current text-red-500" : ""}`} />
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild><Button size="icon" variant="outline" className="h-7 w-7"><Trash2 className="h-3 w-3" /></Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader><AlertDialogTitle>Delete Song</AlertDialogTitle><AlertDialogDescription>Are you sure you want to delete "{song.title}"? This action cannot be undone.</AlertDialogDescription></AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => onDelete(song.id)} className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2">Delete</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
            <div className="h-5 w-px bg-border" />
            {/* Guitar type and tuning controls */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={cycleGuitarType}
                disabled={saveMetadataMutation.isPending}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${
                  song.guitarType === "acoustic"
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                    : song.guitarType === "electric"
                    ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                    : "bg-muted text-muted-foreground"
                }`}
                data-testid="button-guitar-type-mobile-pdf"
                title="Tap to change: Acoustic / Electric / unset"
              >
                {song.guitarType === "acoustic" ? "Acoustic" : song.guitarType === "electric" ? "Electric" : "Guitar?"}
              </button>
              {isEditingTuning ? (
                <div className="flex items-center gap-1">
                  <Input
                    value={editedTuning}
                    onChange={(e) => setEditedTuning(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveTuning();
                      if (e.key === 'Escape') handleCancelTuningEdit();
                    }}
                    className="h-7 text-xs w-28"
                    placeholder="e.g. Drop D"
                    autoFocus
                    data-testid="input-edit-tuning-mobile-pdf"
                  />
                  <Button size="icon" variant="ghost" onClick={handleSaveTuning} disabled={saveMetadataMutation.isPending} className="h-7 w-7" data-testid="button-save-tuning-mobile-pdf"><Save className="h-3 w-3" /></Button>
                  <Button size="icon" variant="ghost" onClick={handleCancelTuningEdit} className="h-7 w-7" data-testid="button-cancel-tuning-mobile-pdf"><X className="h-3 w-3" /></Button>
                </div>
              ) : (
                <button
                  onClick={() => setIsEditingTuning(true)}
                  className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${
                    song.tuning
                      ? "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300"
                      : "bg-muted text-muted-foreground"
                  }`}
                  data-testid="button-edit-tuning-mobile-pdf"
                  title={song.tuning ? `Tuning: ${song.tuning} (tap to edit)` : "Standard tuning (tap to set)"}
                >
                  {song.tuning || "Standard"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div ref={contentRef} className="flex-1 overflow-auto bg-muted/30 flex items-start justify-center p-6">
        <div className="bg-white shadow-lg">
          <Document
            file={`${song.fileUrl}${song.fileUrl.includes('?') ? '&' : '?'}t=${song.id}`}
            onLoadSuccess={onDocumentLoadSuccess}
            loading={
              <div className="w-[600px] h-[800px] flex items-center justify-center">
                <p className="text-muted-foreground">Loading PDF...</p>
              </div>
            }
            error={
              <div className="w-[600px] h-[800px] flex items-center justify-center">
                <p className="text-destructive">Failed to load PDF</p>
              </div>
            }
          >
            <Page
              pageNumber={pageNumber}
              scale={scale}
              renderTextLayer={true}
              renderAnnotationLayer={true}
            />
          </Document>
        </div>
      </div>

      {numPages > 1 && (
        <div className="flex items-center justify-center gap-4 px-6 py-4 border-t border-border bg-card">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPageNumber((prev) => Math.max(prev - 1, 1))}
            disabled={pageNumber <= 1}
            data-testid="button-prev-page"
          >
            <ChevronLeft className="h-4 w-4 mr-1" />
            Previous
          </Button>
          <span className="text-sm">
            Page {pageNumber} of {numPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setPageNumber((prev) => Math.min(prev + 1, numPages))
            }
            disabled={pageNumber >= numPages}
            data-testid="button-next-page"
          >
            Next
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      )}
    </div>
  );
}
