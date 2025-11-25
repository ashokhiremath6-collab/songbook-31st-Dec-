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

const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

export default function PitchShiftingAudioPlayer({
  audioUrl,
  audioType,
  transpose,
  songId,
  onTransposeChange,
  onPlay,
  onPause,
}: PitchShiftingAudioPlayerProps) {
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const processedBufferRef = useRef<AudioBuffer | null>(null);
  const rawAudioDataRef = useRef<ArrayBuffer | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedAtRef = useRef<number>(0);
  const audioUrlRef = useRef<string>(audioUrl);
  const hasUserInteractedRef = useRef<boolean>(false);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [needsUserAction, setNeedsUserAction] = useState(false);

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
      try {
        await ctx.resume();
      } catch (e) {
        console.warn("Failed to resume AudioContext:", e);
      }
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

  const stopPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (e) {
      }
      sourceNodeRef.current = null;
    }
  }, []);

  const decodeAndProcessAudio = useCallback(async (ctx: AudioContext) => {
    if (!rawAudioDataRef.current) return;
    
    try {
      const audioBuffer = await ctx.decodeAudioData(rawAudioDataRef.current.slice(0));
      originalBufferRef.current = audioBuffer;
      setDuration(audioBuffer.duration);

      if (transpose !== 0) {
        const cacheKey = getCacheKey(transpose);
        const cached = await getCachedAudio(cacheKey);
        
        if (cached) {
          const cachedBuffer = arrayBufferToAudioBuffer(cached, ctx);
          processedBufferRef.current = cachedBuffer;
          processedTransposeRef.current = transpose;
        } else {
          setIsProcessing(true);
          const processed = await processAudioWithPitchShift(audioBuffer, transpose);
          processedBufferRef.current = processed;
          processedTransposeRef.current = transpose;
          
          const cacheData = audioBufferToArrayBuffer(processed);
          await setCachedAudio(cacheKey, cacheData);
          setIsProcessing(false);
        }
      } else {
        processedBufferRef.current = audioBuffer;
        processedTransposeRef.current = 0;
      }
      
      setIsLoading(false);
      setNeedsUserAction(false);
    } catch (err) {
      console.error("Error decoding audio:", err);
      setError("Failed to decode audio");
      setIsLoading(false);
    }
  }, [transpose, getCacheKey, processAudioWithPitchShift]);

  const startPlayback = useCallback(async (fromTime: number = 0) => {
    hasUserInteractedRef.current = true;
    
    const ctx = await ensureAudioContext();
    
    if (!processedBufferRef.current) {
      if (rawAudioDataRef.current && !originalBufferRef.current) {
        setIsLoading(true);
        await decodeAndProcessAudio(ctx);
      }
      if (!processedBufferRef.current) return;
    }

    stopPlayback();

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
  }, [ensureAudioContext, stopPlayback, onPlay, onPause, decodeAndProcessAudio]);

  useEffect(() => {
    let isCancelled = false;
    audioUrlRef.current = audioUrl;

    const loadAudio = async () => {
      setIsLoading(true);
      setError(null);
      setNeedsUserAction(false);

      try {
        const response = await fetch(audioUrl);
        if (!response.ok) {
          throw new Error("Failed to fetch audio");
        }
        const arrayBuffer = await response.arrayBuffer();
        
        if (isCancelled) return;
        
        rawAudioDataRef.current = arrayBuffer;
        
        if (isIOS && !hasUserInteractedRef.current) {
          setNeedsUserAction(true);
          setIsLoading(false);
          return;
        }
        
        const ctx = await ensureAudioContext();
        if (isCancelled) return;
        
        await decodeAndProcessAudio(ctx);
      } catch (err) {
        if (isCancelled) return;
        console.error("Error loading audio:", err);
        setError("Failed to load audio");
        setIsLoading(false);
      }
    };

    loadAudio();

    return () => {
      isCancelled = true;
      stopPlayback();
    };
  }, [audioUrl, ensureAudioContext, decodeAndProcessAudio, stopPlayback]);

  useEffect(() => {
    if (!originalBufferRef.current || transpose === processedTransposeRef.current) {
      return;
    }

    let isCancelled = false;
    const wasPlaying = isPlaying;
    const currentPos = pausedAtRef.current;

    if (wasPlaying) {
      stopPlayback();
      setIsPlaying(false);
    }

    const reprocess = async () => {
      const cacheKey = getCacheKey(transpose);
      const cached = await getCachedAudio(cacheKey);
      
      if (cached && !isCancelled) {
        const ctx = await ensureAudioContext();
        const cachedBuffer = arrayBufferToAudioBuffer(cached, ctx);
        processedBufferRef.current = cachedBuffer;
        processedTransposeRef.current = transpose;
        
        if (wasPlaying) {
          await startPlayback(currentPos);
        }
        return;
      }
      
      setIsProcessing(true);
      try {
        const processed = await processAudioWithPitchShift(originalBufferRef.current!, transpose);
        if (isCancelled) return;
        
        processedBufferRef.current = processed;
        processedTransposeRef.current = transpose;
        
        const cacheData = audioBufferToArrayBuffer(processed);
        await setCachedAudio(cacheKey, cacheData);
        
        setIsProcessing(false);

        if (wasPlaying) {
          await startPlayback(currentPos);
        }
      } catch (err) {
        if (isCancelled) return;
        console.error("Error processing audio:", err);
        setIsProcessing(false);
      }
    };

    reprocess();

    return () => {
      isCancelled = true;
    };
  }, [transpose, isPlaying, stopPlayback, startPlayback, processAudioWithPitchShift, getCacheKey, ensureAudioContext]);

  useEffect(() => {
    let animationId: number;

    const updateTime = () => {
      if (isPlaying && audioContextRef.current) {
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

    if (isPlaying) {
      animationId = requestAnimationFrame(updateTime);
    }

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
    };
  }, [isPlaying, duration, onPause]);

  const togglePlayPause = useCallback(async () => {
    hasUserInteractedRef.current = true;
    
    if (needsUserAction) {
      setIsLoading(true);
      const ctx = await ensureAudioContext();
      await decodeAndProcessAudio(ctx);
      await startPlayback(0);
      return;
    }
    
    if (isPlaying) {
      const ctx = audioContextRef.current;
      if (ctx) {
        const elapsed = ctx.currentTime - startTimeRef.current;
        pausedAtRef.current = pausedAtRef.current + elapsed;
      }
      stopPlayback();
      setIsPlaying(false);
      onPause?.();
    } else {
      await startPlayback(pausedAtRef.current);
    }
  }, [isPlaying, stopPlayback, startPlayback, onPause, needsUserAction, ensureAudioContext, decodeAndProcessAudio]);

  const handleSeek = useCallback(async (value: number[]) => {
    const newTime = value[0];
    pausedAtRef.current = newTime;
    setCurrentTime(newTime);

    if (isPlaying) {
      await startPlayback(newTime);
    }
  }, [isPlaying, startPlayback]);

  const adjustTranspose = useCallback((delta: number) => {
    const newTranspose = Math.max(-12, Math.min(12, transpose + delta));
    if (newTranspose !== transpose) {
      onTransposeChange(newTranspose);
    }
  }, [transpose, onTransposeChange]);

  const resetTranspose = useCallback(() => {
    if (transpose !== 0) {
      onTransposeChange(0);
    }
  }, [transpose, onTransposeChange]);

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
          disabled={isLoading || isProcessing}
          data-testid="button-audio-play-pause"
        >
          {isLoading || isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>

        <span className="text-sm text-muted-foreground min-w-[4rem]" data-testid="text-audio-time">
          {needsUserAction ? "Tap play" : `${formatTime(currentTime)} / ${formatTime(duration)}`}
        </span>

        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={handleSeek}
          className="flex-1 min-w-[100px]"
          disabled={isLoading || needsUserAction}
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
