import { useRef, useState, useEffect, useCallback } from "react";
import { Play, Pause, Minus, Plus, RotateCcw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { SoundTouch } from "soundtouch-ts";

interface PitchShiftingAudioPlayerProps {
  audioUrl: string;
  audioType: string;
  transpose: number;
  songId: string;
  onTransposeChange: (transpose: number) => void;
  onPlay?: () => void;
  onPause?: () => void;
}

const DB_NAME = "songbook-audio-cache";
const DB_VERSION = 1;
const STORE_NAME = "transposed-audio";

async function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
}

async function getCachedAudio(key: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(key);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result || null);
    });
  } catch (e) {
    console.warn("IndexedDB not available:", e);
    return null;
  }
}

async function setCachedAudio(key: string, data: ArrayBuffer): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.put(data, key);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  } catch (e) {
    console.warn("Failed to cache audio:", e);
  }
}

function audioBufferToArrayBuffer(audioBuffer: AudioBuffer): ArrayBuffer {
  const channels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  const sampleRate = audioBuffer.sampleRate;
  
  const headerSize = 12;
  const dataSize = channels * length * 4;
  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);
  
  view.setUint32(0, channels, true);
  view.setUint32(4, length, true);
  view.setUint32(8, sampleRate, true);
  
  const floatArray = new Float32Array(buffer, headerSize);
  for (let c = 0; c < channels; c++) {
    const channelData = audioBuffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      floatArray[c * length + i] = channelData[i];
    }
  }
  
  return buffer;
}

function arrayBufferToAudioBuffer(buffer: ArrayBuffer, audioContext: AudioContext): AudioBuffer {
  const view = new DataView(buffer);
  const channels = view.getUint32(0, true);
  const length = view.getUint32(4, true);
  const sampleRate = view.getUint32(8, true);
  
  const audioBuffer = audioContext.createBuffer(channels, length, sampleRate);
  const floatArray = new Float32Array(buffer, 12);
  
  for (let c = 0; c < channels; c++) {
    const channelData = audioBuffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      channelData[i] = floatArray[c * length + i];
    }
  }
  
  return audioBuffer;
}

function asInterleaved(ab: AudioBuffer): Float32Array {
  const channels = ab.numberOfChannels;
  const output = new Float32Array(channels * ab.length);
  for (let i = 0; i < ab.length; i++) {
    for (let c = 0; c < channels; c++) {
      const chan = ab.getChannelData(c);
      output[i * channels + c] = chan[i];
    }
  }
  return output;
}

function asPlanar(
  buffer: Float32Array,
  sampleRate: number,
  channels: number = 2
): AudioBuffer {
  const channelLength = Math.floor(buffer.length / channels);
  const output = new AudioBuffer({
    numberOfChannels: channels,
    length: channelLength,
    sampleRate: sampleRate,
  });

  for (let c = 0; c < channels; c++) {
    const chan = output.getChannelData(c);
    for (let i = 0; i < channelLength; i++) {
      chan[i] = buffer[i * channels + c];
    }
  }

  return output;
}

export default function PitchShiftingAudioPlayer({
  audioUrl,
  audioType,
  transpose,
  songId,
  onTransposeChange,
  onPlay,
  onPause,
}: PitchShiftingAudioPlayerProps) {
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const processedBufferRef = useRef<AudioBuffer | null>(null);
  const rawAudioDataRef = useRef<ArrayBuffer | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedAtRef = useRef<number>(0);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [useNativeAudio, setUseNativeAudio] = useState(transpose === 0);

  const processedTransposeRef = useRef<number>(transpose);

  const getCacheKey = useCallback((semitones: number) => {
    return `${songId}_${audioUrl}_${semitones}`;
  }, [songId, audioUrl]);

  const ensureAudioContext = useCallback(async (): Promise<AudioContext> => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    
    const ctx = audioContextRef.current;
    
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    
    return ctx;
  }, []);

  const processAudioWithPitchShift = useCallback(async (audioBuffer: AudioBuffer, semitones: number): Promise<AudioBuffer> => {
    if (semitones === 0) {
      return audioBuffer;
    }

    const sampleRate = audioBuffer.sampleRate;
    const channels = audioBuffer.numberOfChannels;
    
    const st = new SoundTouch(sampleRate);
    st.pitch = Math.pow(2, semitones / 12);
    st.tempo = 1.0;

    const interleaved = asInterleaved(audioBuffer);
    st.inputBuffer.putSamples(interleaved);
    st.process();

    const outputLength = audioBuffer.length * channels;
    const receiver = new Float32Array(outputLength);
    
    let received = 0;
    const chunkSize = 4096;
    
    while (st.outputBuffer.frameCount > 0 || st.inputBuffer.frameCount > 0) {
      st.process();
      const available = st.outputBuffer.frameCount;
      if (available > 0) {
        const toReceive = Math.min(chunkSize, available);
        const chunk = new Float32Array(toReceive * channels);
        st.outputBuffer.receiveSamples(chunk, toReceive);
        
        for (let i = 0; i < chunk.length && received + i < outputLength; i++) {
          receiver[received + i] = chunk[i];
        }
        received += toReceive * channels;
      } else {
        break;
      }
    }

    const actualLength = Math.min(received, outputLength);
    return asPlanar(receiver.subarray(0, actualLength), sampleRate, channels);
  }, []);

  const stopWebAudioPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (e) {
      }
      sourceNodeRef.current = null;
    }
  }, []);

  const stopNativePlayback = useCallback(() => {
    if (audioElementRef.current) {
      audioElementRef.current.pause();
    }
  }, []);

  const stopPlayback = useCallback(() => {
    stopWebAudioPlayback();
    stopNativePlayback();
  }, [stopWebAudioPlayback, stopNativePlayback]);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto"; // Changed from "metadata" to "auto" for better iOS support
    audio.crossOrigin = "anonymous"; // May help with some CORS issues
    // iOS Safari specific attributes
    (audio as any).playsInline = true;
    (audio as any).webkitPlaysInline = true;
    audioElementRef.current = audio;
    
    const handleLoadedMetadata = () => {
      setDuration(audio.duration);
      setIsLoading(false);
    };
    
    const handleCanPlayThrough = () => {
      // Additional event for iOS - audio is ready to play through
      if (isLoading) {
        setIsLoading(false);
      }
    };
    
    const handleTimeUpdate = () => {
      if (useNativeAudio) {
        setCurrentTime(audio.currentTime);
      }
    };
    
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      onPause?.();
    };
    
    const handleError = (e: Event) => {
      const audioError = (e.target as HTMLAudioElement)?.error;
      console.error("Audio element error:", audioError?.message || e);
      // Don't set error for network issues during preload - user can still tap play
      if (audioError?.code !== MediaError.MEDIA_ERR_NETWORK) {
        setError("Failed to load audio");
      }
      setIsLoading(false);
    };
    
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("canplaythrough", handleCanPlayThrough);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);
    
    audio.src = audioUrl;
    audio.load();
    
    return () => {
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("canplaythrough", handleCanPlayThrough);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      audio.pause();
      audio.src = "";
    };
  }, [audioUrl, onPause, useNativeAudio, isLoading]);

  useEffect(() => {
    if (transpose === 0) {
      setUseNativeAudio(true);
      stopWebAudioPlayback();
      return;
    }
    
    setUseNativeAudio(false);
    stopNativePlayback();
    
    let isCancelled = false;

    const prepareTransposedAudio = async () => {
      try {
        const ctx = await ensureAudioContext();
        
        const cacheKey = getCacheKey(transpose);
        const cached = await getCachedAudio(cacheKey);
        
        if (cached && !isCancelled) {
          const cachedBuffer = arrayBufferToAudioBuffer(cached, ctx);
          processedBufferRef.current = cachedBuffer;
          processedTransposeRef.current = transpose;
          return;
        }
        
        if (!rawAudioDataRef.current) {
          const response = await fetch(audioUrl);
          if (!response.ok) throw new Error("Failed to fetch audio");
          rawAudioDataRef.current = await response.arrayBuffer();
        }
        
        if (isCancelled) return;
        
        if (!originalBufferRef.current) {
          const audioBuffer = await ctx.decodeAudioData(rawAudioDataRef.current.slice(0));
          originalBufferRef.current = audioBuffer;
        }
        
        if (isCancelled) return;
        
        setIsProcessing(true);
        const processed = await processAudioWithPitchShift(originalBufferRef.current, transpose);
        
        if (isCancelled) return;
        
        processedBufferRef.current = processed;
        processedTransposeRef.current = transpose;
        
        const cacheData = audioBufferToArrayBuffer(processed);
        await setCachedAudio(cacheKey, cacheData);
        
        setIsProcessing(false);
      } catch (err) {
        if (isCancelled) return;
        console.error("Error preparing transposed audio:", err);
        setIsProcessing(false);
      }
    };

    prepareTransposedAudio();

    return () => {
      isCancelled = true;
    };
  }, [transpose, audioUrl, ensureAudioContext, getCacheKey, processAudioWithPitchShift, stopWebAudioPlayback, stopNativePlayback]);

  useEffect(() => {
    let animationId: number;

    const updateTime = () => {
      if (isPlaying && !useNativeAudio && audioContextRef.current) {
        const elapsed = audioContextRef.current.currentTime - startTimeRef.current;
        const newTime = pausedAtRef.current + elapsed;
        
        if (newTime >= duration) {
          setCurrentTime(duration);
          setIsPlaying(false);
          pausedAtRef.current = 0;
          setCurrentTime(0);
          onPause?.();
        } else {
          setCurrentTime(newTime);
          animationId = requestAnimationFrame(updateTime);
        }
      }
    };

    if (isPlaying && !useNativeAudio) {
      animationId = requestAnimationFrame(updateTime);
    }

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
    };
  }, [isPlaying, useNativeAudio, duration, onPause]);

  const startNativePlayback = useCallback(async (fromTime: number = 0) => {
    if (!audioElementRef.current) return;
    
    const audio = audioElementRef.current;
    audio.currentTime = fromTime;
    
    try {
      // iOS Safari requires AudioContext resume even for native audio in some cases
      if (audioContextRef.current && audioContextRef.current.state === "suspended") {
        await audioContextRef.current.resume();
      }
      
      // For iOS, we need to ensure the audio element is ready
      if (audio.readyState < 2) {
        // Wait for enough data to be loaded
        await new Promise<void>((resolve, reject) => {
          const onCanPlay = () => {
            audio.removeEventListener("canplay", onCanPlay);
            audio.removeEventListener("error", onError);
            resolve();
          };
          const onError = () => {
            audio.removeEventListener("canplay", onCanPlay);
            audio.removeEventListener("error", onError);
            reject(new Error("Audio load failed"));
          };
          audio.addEventListener("canplay", onCanPlay);
          audio.addEventListener("error", onError);
          audio.load();
        });
      }
      
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        await playPromise;
      }
      setIsPlaying(true);
      onPlay?.();
    } catch (err: any) {
      console.error("Native audio play failed:", err);
      // Provide more specific error messages
      if (err.name === "NotAllowedError") {
        setError("Tap play again to start audio");
      } else if (err.name === "AbortError") {
        // This often happens on iOS when the play is interrupted
        setError("Audio interrupted - tap play again");
      } else {
        setError("Audio playback failed - try again");
      }
    }
  }, [onPlay]);

  const startWebAudioPlayback = useCallback(async (fromTime: number = 0) => {
    if (!processedBufferRef.current) {
      console.warn("No processed buffer available");
      return;
    }

    stopWebAudioPlayback();

    const ctx = await ensureAudioContext();
    const source = ctx.createBufferSource();
    source.buffer = processedBufferRef.current;
    source.connect(ctx.destination);

    source.onended = () => {
      setIsPlaying(false);
      pausedAtRef.current = 0;
      setCurrentTime(0);
      onPause?.();
    };

    sourceNodeRef.current = source;
    startTimeRef.current = ctx.currentTime;
    pausedAtRef.current = fromTime;

    const offset = Math.max(0, Math.min(fromTime, processedBufferRef.current.duration - 0.01));
    source.start(0, offset);
    setIsPlaying(true);
    onPlay?.();
  }, [ensureAudioContext, stopWebAudioPlayback, onPlay, onPause]);

  const togglePlayPause = useCallback(async () => {
    // Clear any previous error when user tries to play
    if (error) {
      setError(null);
    }
    
    if (isPlaying) {
      if (useNativeAudio) {
        if (audioElementRef.current) {
          audioElementRef.current.pause();
        }
      } else {
        const ctx = audioContextRef.current;
        if (ctx) {
          const elapsed = ctx.currentTime - startTimeRef.current;
          pausedAtRef.current = pausedAtRef.current + elapsed;
        }
        stopWebAudioPlayback();
      }
      setIsPlaying(false);
      onPause?.();
    } else {
      // iOS requires AudioContext to be created/resumed from a user gesture
      // Create it here if it doesn't exist, ensuring it's from a tap
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContext();
      }
      if (audioContextRef.current.state === "suspended") {
        try {
          await audioContextRef.current.resume();
        } catch (e) {
          console.warn("Failed to resume AudioContext:", e);
        }
      }
      
      if (useNativeAudio) {
        await startNativePlayback(audioElementRef.current?.currentTime || 0);
      } else {
        if (isProcessing) return;
        await startWebAudioPlayback(pausedAtRef.current);
      }
    }
  }, [isPlaying, useNativeAudio, isProcessing, error, stopWebAudioPlayback, startNativePlayback, startWebAudioPlayback, onPause]);

  const handleSeek = useCallback(async (value: number[]) => {
    const newTime = value[0];
    
    if (useNativeAudio) {
      if (audioElementRef.current) {
        audioElementRef.current.currentTime = newTime;
      }
      setCurrentTime(newTime);
    } else {
      pausedAtRef.current = newTime;
      setCurrentTime(newTime);
      
      if (isPlaying) {
        await startWebAudioPlayback(newTime);
      }
    }
  }, [useNativeAudio, isPlaying, startWebAudioPlayback]);

  const adjustTranspose = useCallback((delta: number) => {
    const newTranspose = Math.max(-12, Math.min(12, transpose + delta));
    if (newTranspose !== transpose) {
      if (isPlaying) {
        stopPlayback();
        setIsPlaying(false);
      }
      onTransposeChange(newTranspose);
    }
  }, [transpose, onTransposeChange, isPlaying, stopPlayback]);

  const resetTranspose = useCallback(() => {
    if (transpose !== 0) {
      if (isPlaying) {
        stopPlayback();
        setIsPlaying(false);
      }
      onTransposeChange(0);
    }
  }, [transpose, onTransposeChange, isPlaying, stopPlayback]);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const getTransposeLabel = (semitones: number): string => {
    if (semitones === 0) return "0";
    return semitones > 0 ? `+${semitones}` : `${semitones}`;
  };

  if (error) {
    return (
      <div className="px-6 py-3 border-b border-border bg-muted/30 text-sm text-destructive">
        {error}
      </div>
    );
  }

  return (
    <div className="px-6 py-3 border-b border-border bg-muted/30">
      <div className="flex items-center gap-3 flex-wrap">
        <Button
          size="icon"
          variant="outline"
          onClick={togglePlayPause}
          disabled={isLoading || (isProcessing && !useNativeAudio && transpose !== 0)}
          data-testid="button-audio-play-pause"
        >
          {isLoading || (isProcessing && !useNativeAudio && transpose !== 0) ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>

        <span className="text-sm text-muted-foreground min-w-[4rem]" data-testid="text-audio-time">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={handleSeek}
          className="flex-1 min-w-[100px]"
          disabled={isLoading}
          data-testid="slider-audio-seek"
        />

        <div className="h-6 w-px bg-border hidden sm:block" />

        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="outline"
            onClick={() => adjustTranspose(-1)}
            disabled={transpose <= -12 || isProcessing}
            data-testid="button-transpose-down"
            title="Transpose down 1 semitone"
          >
            <Minus className="h-4 w-4" />
          </Button>

          <Badge 
            variant="secondary" 
            className="px-2 min-w-[3rem] justify-center font-mono"
            data-testid="text-transpose-value"
          >
            {isProcessing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              getTransposeLabel(transpose)
            )}
          </Badge>

          <Button
            size="icon"
            variant="outline"
            onClick={() => adjustTranspose(1)}
            disabled={transpose >= 12 || isProcessing}
            data-testid="button-transpose-up"
            title="Transpose up 1 semitone"
          >
            <Plus className="h-4 w-4" />
          </Button>

          <Button
            size="icon"
            variant="outline"
            onClick={resetTranspose}
            disabled={transpose === 0 || isProcessing}
            data-testid="button-transpose-reset"
            title="Reset transpose to original key"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
