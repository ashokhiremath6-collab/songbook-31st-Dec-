import { useState, useRef, useEffect, useCallback } from "react";
import { SoundTouch } from "soundtouch-ts";
import { Play, Pause, Volume2, VolumeX, Loader2, Download, SkipBack, Upload, Trash2, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import * as lamejs from "@breezystack/lamejs";

// Module-level caches — survive component unmount/remount (navigation away and back)
const processedAudioCache = new Map<string, AudioBuffer>(); // keyed by `${src}_${semitones}_${tempo}`
const iosMp3BlobCache = new Map<string, string>();          // keyed by `${src}_${semitones}_${tempo}`
const originalAudioCache = new Map<string, AudioBuffer>();  // keyed by src

interface PitchShiftedAudioProps {
  src: string;
  transpose: number;
  fineTune?: number;
  songId: string;
  songTitle?: string;
  audioGain?: number;
  playbackSpeed?: number;
  onPlay?: () => void;
  onPause?: () => void;
  onTransposeChange?: (semitones: number) => void;
  onAudioGainChange?: (gain: number) => void;
  onPlaybackSpeedChange?: (speed: number) => void;
  onReplaceAudio?: () => void;
  onRemoveAudio?: () => void;
  isUploadingAudio?: boolean;
  isRemovingAudio?: boolean;
  isMobile?: boolean;
}

function audioBufferToMp3(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const kbps = 192;
  
  const mp3encoder = new lamejs.Mp3Encoder(numChannels, sampleRate, kbps);
  const mp3Data: Int8Array[] = [];
  
  const sampleBlockSize = 1152;
  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;
  
  for (let i = 0; i < buffer.length; i += sampleBlockSize) {
    const leftChunk = new Int16Array(sampleBlockSize);
    const rightChunk = new Int16Array(sampleBlockSize);
    
    for (let j = 0; j < sampleBlockSize && (i + j) < buffer.length; j++) {
      const idx = i + j;
      leftChunk[j] = Math.max(-32768, Math.min(32767, Math.round(left[idx] * 32767)));
      rightChunk[j] = Math.max(-32768, Math.min(32767, Math.round(right[idx] * 32767)));
    }
    
    const mp3buf = mp3encoder.encodeBuffer(leftChunk, rightChunk);
    if (mp3buf.length > 0) {
      mp3Data.push(new Int8Array(mp3buf));
    }
  }
  
  const mp3buf = mp3encoder.flush();
  if (mp3buf.length > 0) {
    mp3Data.push(new Int8Array(mp3buf));
  }
  
  return new Blob(mp3Data, { type: "audio/mpeg" });
}

const isIOS = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

// Tiny silent WAV used to unlock iOS audio output on the first user gesture,
// so a later programmatic play() (e.g. queued while loading) isn't blocked.
const SILENT_AUDIO_URI = (() => {
  // A real 100ms WAV. The previous header-only file had zero audio samples,
  // which can leave Safari's play() promise pending indefinitely.
  const bytes = new Uint8Array(844);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    value.split("").forEach((char, i) => { bytes[offset + i] = char.charCodeAt(0); });
  text(0, "RIFF"); view.setUint32(4, 836, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true); view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); text(36, "data"); view.setUint32(40, 800, true);
  bytes.fill(128, 44);
  return `data:audio/wav;base64,${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))}`;
})();

async function waitForPlayback(play: Promise<void>, timeoutMs = 10000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      play,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Playback did not start. Tap Play to retry.")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const getAudioContext = (): AudioContext => {
  const AudioContextClass =
    window.AudioContext || (window as any).webkitAudioContext;
  return new AudioContextClass();
};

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

export default function PitchShiftedAudio({
  src,
  transpose,
  fineTune = 0,
  songId,
  songTitle,
  audioGain,
  playbackSpeed,
  onPlay,
  onPause,
  onTransposeChange,
  onAudioGainChange,
  onPlaybackSpeedChange,
  onReplaceAudio,
  onRemoveAudio,
  isUploadingAudio,
  isRemovingAudio,
  isMobile = false,
}: PitchShiftedAudioProps) {
  const effectiveSemitones = transpose + fineTune;
  const { toast } = useToast();
  const [isPlaying, setIsPlaying] = useState(false);
  const [playQueued, setPlayQueued] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showMobileAudioControls, setShowMobileAudioControls] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processingProgress, setProcessingProgress] = useState(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const srcRef = useRef(src);
  useEffect(() => { srcRef.current = src; }, [src]);
  const startTimeRef = useRef<number>(0);
  const pauseOffsetRef = useRef<number>(0);
  const animationFrameRef = useRef<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const isIOSDevice = useRef(isIOS());
  
  // iOS fallback: HTML5 Audio element for reliable playback
  const html5AudioRef = useRef<HTMLAudioElement | null>(null);
  const useHtml5Fallback = useRef(false);
  const isTogglingRef = useRef(false); // Prevent rapid button taps
  const isPlayingRef = useRef(false); // Track playing state for animation frames
  const isSeekingRef = useRef(false); // Prevent progress updates while seeking
  const isManualStopRef = useRef(false); // Track if playback was manually stopped (pause)
  const currentTimeRef = useRef(0); // Track current time in a ref for reliable pause position
  const audioUnlockedRef = useRef(false); // iOS: has audio output been unlocked by a gesture
  const audioUnlockPromiseRef = useRef<Promise<void> | null>(null);
  const playbackGenerationRef = useRef(0);

  const ensureAudioContext = useCallback(async (resumeForPlayback = true) => {
    if (
      !audioContextRef.current ||
      audioContextRef.current.state === "closed"
    ) {
      audioContextRef.current = getAudioContext();
    }

    if (resumeForPlayback && audioContextRef.current.state === "suspended") {
      try {
        await audioContextRef.current.resume();
      } catch (err) {
        console.warn("Could not resume audio context:", err);
      }
    }

    return audioContextRef.current;
  }, []);

  const processWithWorker = useCallback(
    (
      interleaved: Float32Array,
      sampleRate: number,
      channels: number,
      semitones: number,
      tempo: number = 1.0
    ): Promise<Float32Array> => {
      return new Promise((resolve, reject) => {
        try {
          if (!workerRef.current) {
            workerRef.current = new Worker(
              new URL("../workers/pitchShiftWorker.ts", import.meta.url),
              { type: "module" }
            );
          }
        } catch (workerError) {
          console.warn("Failed to create worker, will use fallback:", workerError);
          reject(new Error("Worker initialization failed"));
          return;
        }

        const worker = workerRef.current;

        const handleMessage = (event: MessageEvent) => {
          const data = event.data;
          if (data.type === "progress") {
            setProcessingProgress(data.percent);
          } else if (data.type === "complete") {
            worker.removeEventListener("message", handleMessage);
            worker.removeEventListener("error", handleError);
            resolve(data.processed);
          } else if (data.type === "error") {
            worker.removeEventListener("message", handleMessage);
            worker.removeEventListener("error", handleError);
            reject(new Error(data.message));
          }
        };

        const handleError = (err: ErrorEvent) => {
          worker.removeEventListener("message", handleMessage);
          worker.removeEventListener("error", handleError);
          reject(new Error(err.message || "Worker error"));
        };

        worker.addEventListener("message", handleMessage);
        worker.addEventListener("error", handleError);

        const interleavedCopy = new Float32Array(interleaved);
        worker.postMessage(
          {
            type: "process",
            interleaved: interleavedCopy,
            sampleRate,
            channels,
            semitones,
            tempo,
          },
          [interleavedCopy.buffer]
        );
      });
    },
    []
  );

  const processOnMainThread = useCallback(
    async (
      interleaved: Float32Array,
      sampleRate: number,
      channels: number,
      semitones: number,
      tempo: number = 1.0
    ): Promise<Float32Array> => {
      // If no changes needed, return original
      if (semitones === 0 && tempo === 1.0) {
        return interleaved;
      }

      const st = new SoundTouch(sampleRate);
      
      // Apply correction (-0.12 semitones / ~12 cents) to compensate for SoundTouch sharpness
      const correctedSemitones = semitones - 0.12;
      const pitchRatio = Math.pow(2, correctedSemitones / 12);
      
      // Set all parameters explicitly for accurate pitch shifting and tempo change
      st.pitch = pitchRatio;
      st.tempo = tempo;  // Apply tempo change (time stretch without pitch change)
      st.rate = 1.0;     // Keep playback rate unchanged

      const inputChunkSize = 8192;
      const totalSamples = interleaved.length;
      let inputOffset = 0;

      const outputChunks: Float32Array[] = [];
      const chunkSize = 4096;

      while (inputOffset < totalSamples) {
        const remaining = totalSamples - inputOffset;
        const chunkLength = Math.min(inputChunkSize, remaining);
        const chunk = interleaved.subarray(inputOffset, inputOffset + chunkLength);

        st.inputBuffer.putSamples(chunk);
        inputOffset += chunkLength;

        st.process();

        while (st.outputBuffer.frameCount > 0) {
          const available = st.outputBuffer.frameCount;
          const toReceive = Math.min(available, chunkSize);
          const outputChunk = new Float32Array(toReceive * channels);
          st.outputBuffer.receiveSamples(outputChunk, toReceive);
          outputChunks.push(outputChunk);
        }

        setProcessingProgress(Math.round((inputOffset / totalSamples) * 100));

        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      // Flush remaining samples from SoundTouch
      st.process();
      
      // Try to flush if the method exists
      if (typeof (st as any).flush === 'function') {
        (st as any).flush();
      }

      // Collect remaining output
      while (st.outputBuffer.frameCount > 0) {
        const available = st.outputBuffer.frameCount;
        const toReceive = Math.min(available, chunkSize);
        const outputChunk = new Float32Array(toReceive * channels);
        st.outputBuffer.receiveSamples(outputChunk, toReceive);
        outputChunks.push(outputChunk);
      }

      const totalLength = outputChunks.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const finalBuffer = new Float32Array(totalLength);
      let offset = 0;
      for (const chunk of outputChunks) {
        finalBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // Apply peak normalization - find the peak and normalize to 0.9 to preserve headroom
      // This prevents distortion while maintaining consistent volume levels
      let peak = 0;
      for (let i = 0; i < finalBuffer.length; i++) {
        const abs = Math.abs(finalBuffer[i]);
        if (abs > peak) peak = abs;
      }
      
      // Only normalize if peak is too low (below 0.5) or too high (above 0.95)
      // Target level is 0.9 to leave headroom for the external gain control
      const targetPeak = 0.9;
      if (peak > 0.001) { // Avoid division by near-zero
        let normalizationGain = 1.0;
        if (peak < 0.5) {
          // Audio is too quiet after pitch shift, boost it
          normalizationGain = Math.min(targetPeak / peak, 2.0); // Cap boost at 2x
        } else if (peak > 0.95) {
          // Audio is too hot, reduce to prevent clipping
          normalizationGain = targetPeak / peak;
        }
        
        if (normalizationGain !== 1.0) {
          for (let i = 0; i < finalBuffer.length; i++) {
            finalBuffer[i] = finalBuffer[i] * normalizationGain;
          }
        }
      }

      return finalBuffer;
    },
    []
  );

  const processAudioWithPitchShift = useCallback(
    async (buffer: AudioBuffer, semitones: number, tempo: number = 1.0): Promise<AudioBuffer> => {
      // If no changes needed, return original buffer
      if (semitones === 0 && tempo === 1.0) {
        return buffer;
      }

      // Use compound cache key including src so different songs never collide
      const cacheKey = `${srcRef.current}_${semitones}_${tempo.toFixed(1)}`;
      const cached = processedAudioCache.get(cacheKey);
      if (cached) {
        console.log("[Audio] Using cached buffer for pitch:", semitones, "tempo:", tempo);
        return cached;
      }

      setIsProcessing(true);
      setProcessingProgress(0);

      try {
        await new Promise((resolve) => setTimeout(resolve, 0));

        const sampleRate = buffer.sampleRate;
        const channels = buffer.numberOfChannels;
        const interleaved = asInterleaved(buffer);

        let processedData: Float32Array;

        console.log("[Audio] Processing with pitch:", semitones, "tempo:", tempo);

        if (isIOSDevice.current) {
          try {
            processedData = await processWithWorker(
              interleaved,
              sampleRate,
              channels,
              semitones,
              tempo
            );
          } catch (workerError) {
            console.warn("Worker failed on iOS, trying main thread:", workerError);
            try {
              processedData = await processOnMainThread(
                new Float32Array(interleaved),
                sampleRate,
                channels,
                semitones,
                tempo
              );
            } catch (mainThreadError) {
              console.warn("Main thread also failed, using original audio:", mainThreadError);
              return buffer;
            }
          }
        } else {
          processedData = await processOnMainThread(
            interleaved,
            sampleRate,
            channels,
            semitones,
            tempo
          );
        }

        const processedAudio = asPlanar(processedData, sampleRate, channels);

        processedAudioCache.set(cacheKey, processedAudio);

        return processedAudio;
      } finally {
        setIsProcessing(false);
        setProcessingProgress(0);
      }
    },
    [processWithWorker, processOnMainThread]
  );

  useEffect(() => {
    let cancelled = false;

    const loadAudio = async () => {
      setIsLoading(true);
      setError(null);
      console.log("[Audio] Loading audio from:", src, "iOS:", isIOSDevice.current);

      try {
        // Loading/decoding works while suspended. Awaiting resume here can hang
        // until a user gesture, especially when this component is lazy-loaded.
        const ctx = await ensureAudioContext(false);
        console.log("[Audio] Got AudioContext, state:", ctx.state);

        // Check if we already have this audio decoded (avoids re-fetching on navigation back)
        const cachedOriginal = originalAudioCache.get(src);
        if (cachedOriginal) {
          console.log("[Audio] Using cached original buffer for:", src);
          if (cancelled) return;
          originalBufferRef.current = cachedOriginal;
          setDuration(cachedOriginal.duration);
          console.log("[Audio] Audio ready from cache");
          return;
        }

        const response = await fetch(src);
        if (!response.ok) throw new Error("Failed to fetch audio: " + response.status);
        console.log("[Audio] Fetched audio, content-type:", response.headers.get("content-type"));

        const arrayBuffer = await response.arrayBuffer();
        console.log("[Audio] Got ArrayBuffer, size:", arrayBuffer.byteLength, "bytes");

        const audioBuffer = await new Promise<AudioBuffer>((resolve, reject) => {
          ctx.decodeAudioData(
            arrayBuffer,
            (buffer) => {
              console.log("[Audio] Decoded successfully:", buffer.duration, "sec,", buffer.sampleRate, "Hz,", buffer.numberOfChannels, "ch");
              resolve(buffer);
            },
            (err) => {
              console.error("[Audio] Decode failed:", err);
              reject(err || new Error("Failed to decode audio"));
            }
          );
        });

        if (cancelled) return;

        originalAudioCache.set(src, audioBuffer);
        originalBufferRef.current = audioBuffer;
        setDuration(audioBuffer.duration);
        console.log("[Audio] Audio loaded and ready");
      } catch (err) {
        console.error("[Audio] Error loading audio:", err);
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setError("Failed to load: " + msg);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadAudio();

    return () => {
      cancelled = true;
      playbackGenerationRef.current++;
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
        } catch {}
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      // Cleanup iOS HTML5 Audio fallback
      if (html5AudioRef.current) {
        html5AudioRef.current.pause();
        html5AudioRef.current.src = "";
        html5AudioRef.current = null;
      }
      useHtml5Fallback.current = false;
      // Clear any queued play intent so it doesn't leak to the next song
      setPlayQueued(false);
      audioUnlockedRef.current = false;
      audioUnlockPromiseRef.current = null;
    };
  }, [src, ensureAudioContext]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const updateProgress = useCallback(() => {
    // Skip updates while user is seeking
    if (isSeekingRef.current) {
      animationFrameRef.current = requestAnimationFrame(updateProgress);
      return;
    }
    
    // Use ref instead of state to avoid stale closure issues
    if (audioContextRef.current && isPlayingRef.current) {
      const elapsed =
        audioContextRef.current.currentTime - startTimeRef.current;
      // Use original buffer duration for progress tracking (tempo changes are handled separately)
      const bufferDuration = originalBufferRef.current?.duration || duration;

      const newTime = Math.min(elapsed, bufferDuration);
      currentTimeRef.current = newTime; // Update ref for reliable pause position
      setCurrentTime(newTime);

      if (elapsed < bufferDuration) {
        animationFrameRef.current = requestAnimationFrame(updateProgress);
      } else {
        currentTimeRef.current = 0;
        isPlayingRef.current = false;
        setIsPlaying(false);
        setCurrentTime(0);
        pauseOffsetRef.current = 0;
        onPause?.();
      }
    }
  }, [duration, transpose, onPause]);

  // Track current audio URL to avoid reloading same source
  const currentAudioUrlRef = useRef<string>("");
  
  const isPreprocessingRef = useRef(false);
  useEffect(() => {
    // Pre-process audio in background for ALL devices as soon as the buffer is ready.
    // This ensures zero processing delay when the user presses play.
    const tempo = playbackSpeed ?? 1.0;
    const needsProcessing = effectiveSemitones !== 0 || tempo !== 1.0;
    const cacheKey = `${src}_${effectiveSemitones}_${tempo.toFixed(1)}`;
    const isAlreadyCached = iosMp3BlobCache.has(cacheKey) || processedAudioCache.has(cacheKey);

    if (originalBufferRef.current && needsProcessing && !isAlreadyCached && !isPreprocessingRef.current) {
      isPreprocessingRef.current = true;
      console.log("[Audio] Background pre-processing for pitch:", effectiveSemitones, "tempo:", tempo);

      (async () => {
        try {
          const buffer = await processAudioWithPitchShift(originalBufferRef.current!, effectiveSemitones, tempo);
          // On iOS we also need an MP3 blob for the HTML5 audio element
          if (isIOS) {
            const mp3Blob = audioBufferToMp3(buffer);
            const audioUrl = URL.createObjectURL(mp3Blob);
            iosMp3BlobCache.set(cacheKey, audioUrl);
          }
          console.log("[Audio] Background pre-processing complete for:", cacheKey);
        } catch (err) {
          console.error("[Audio] Background pre-processing failed:", err);
        } finally {
          isPreprocessingRef.current = false;
        }
      })();
    }
  }, [src, effectiveSemitones, playbackSpeed, isIOS, processAudioWithPitchShift]);
  
  const startPlaybackIOS = useCallback(
    async (offset: number = 0) => {
      const generation = playbackGenerationRef.current;
      const isCurrent = () => generation === playbackGenerationRef.current;
      // Clear any previous error when attempting to play
      setError(null);
      
      try {
        console.log("[Audio iOS] Starting playback, pitch:", effectiveSemitones, "offset:", offset);
        // Finish the gesture unlock before replacing its silent source. Otherwise
        // its delayed pause callback can pause the real track after the first tap.
        if (audioUnlockPromiseRef.current) await audioUnlockPromiseRef.current;
        if (!isCurrent()) return;
        
        let audioUrl: string;
        
        // Use compound cache key for pitch + tempo (includes src to avoid cross-song collisions)
        const tempo = playbackSpeed ?? 1.0;
        const cacheKey = `${src}_${effectiveSemitones}_${tempo.toFixed(1)}`;
        
        if (effectiveSemitones === 0 && tempo === 1.0) {
          // NO PROCESSING: Use original file directly - instant playback!
          audioUrl = src;
          console.log("[Audio iOS] Using original file (no pitch shift, no tempo change)");
        } else {
          // PROCESSING NEEDED: Check cache first
          const cachedUrl = iosMp3BlobCache.get(cacheKey);
          
          if (cachedUrl) {
            audioUrl = cachedUrl;
            console.log("[Audio iOS] Using cached MP3 for pitch:", effectiveSemitones, "tempo:", tempo);
          } else {
            // Need to encode - show processing state
            setIsProcessing(true);
            console.log("[Audio iOS] Encoding MP3 for pitch:", effectiveSemitones, "tempo:", tempo);
            
            const originalBuffer = originalBufferRef.current;
            if (!originalBuffer) {
              setError("Audio not loaded yet");
              setIsProcessing(false);
              return;
            }

            const buffer = await processAudioWithPitchShift(originalBuffer, effectiveSemitones, tempo);
            if (!isCurrent()) return;
            const mp3Blob = audioBufferToMp3(buffer);
            audioUrl = URL.createObjectURL(mp3Blob);
            
            // Cache for future use with compound key
            iosMp3BlobCache.set(cacheKey, audioUrl);
            setIsProcessing(false);
            console.log("[Audio iOS] MP3 encoded and cached, size:", mp3Blob.size);
          }
        }

        // Reuse the existing (gesture-unlocked) audio element when possible -
        // only its src needs updating. Creating a brand new element would lose
        // the iOS unlock and require another user tap.
        const needsNewAudio = !html5AudioRef.current || currentAudioUrlRef.current !== audioUrl;
        
        if (needsNewAudio) {
          // Reuse the unlocked element if we have one; otherwise create it.
          let audio = html5AudioRef.current;
          if (audio) {
            audio.pause();
          } else {
            audio = new Audio();
            audio.preload = "auto";
            html5AudioRef.current = audio;
          }
          audio.volume = isMuted ? 0 : volume;
          
          useHtml5Fallback.current = true;
          currentAudioUrlRef.current = audioUrl;
          
          audio.onended = () => {
            console.log("[Audio iOS] Playback ended");
            currentTimeRef.current = 0;
            isPlayingRef.current = false;
            setIsPlaying(false);
            setCurrentTime(0);
            pauseOffsetRef.current = 0;
            onPause?.();
          };

          // Call play in the original tap, without waiting for canplaythrough.
          // Safari loses the user gesture when we await buffering first.
          audio.src = audioUrl;
          audio.onloadedmetadata = () => {
            if (isCurrent() && Number.isFinite(audio.duration)) setDuration(audio.duration);
          };

          // Update duration
          if (audio.duration && isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
        } else {
          console.log("[Audio iOS] Reusing existing audio element");
        }

        const audio = html5AudioRef.current!;
        audio.volume = isMuted ? 0 : volume;
        
        // Note: playbackRate is set to 1.0 because tempo is already applied via SoundTouch
        // This preserves pitch while changing speed
        audio.playbackRate = 1.0;

        // Set currentTime for seeking
        if (offset > 0) {
          audio.currentTime = offset;
        }

        await waitForPlayback(audio.play());
        if (!isCurrent()) {
          audio.pause();
          return;
        }
        console.log("[Audio iOS] HTML5 Audio playing");
        
        // Initialize currentTimeRef to the starting offset
        currentTimeRef.current = offset;
        isPlayingRef.current = true;
        setIsPlaying(true);
        onPlay?.();
        
        // Start progress tracking with requestAnimationFrame
        const updateHtml5Progress = () => {
          if (html5AudioRef.current && !html5AudioRef.current.paused) {
            // Skip updates while user is seeking
            if (!isSeekingRef.current) {
              const newTime = html5AudioRef.current.currentTime;
              currentTimeRef.current = newTime; // Update ref for reliable pause position
              setCurrentTime(newTime);
            }
            animationFrameRef.current = requestAnimationFrame(updateHtml5Progress);
          }
        };
        animationFrameRef.current = requestAnimationFrame(updateHtml5Progress);

      } catch (err) {
        if (!isCurrent()) return;
        html5AudioRef.current?.pause();
        audioUnlockedRef.current = false;
        audioUnlockPromiseRef.current = null;
        console.error("[Audio iOS] Error:", err);
        setIsProcessing(false);
        const msg = err instanceof Error ? err.message : String(err);
        // Only show error for actual failures, not for user-initiated stops
        if (!msg.includes("interrupted") && !msg.includes("AbortError")) {
          setError("Failed to play: " + msg);
        }
      }
    },
    [src, effectiveSemitones, isMuted, volume, playbackSpeed, onPlay, onPause, processAudioWithPitchShift]
  );
  
  // Reset current audio URL tracking when song changes
  useEffect(() => {
    currentAudioUrlRef.current = "";
  }, [src]);

  const startPlayback = useCallback(
    async (offset: number = 0) => {
      // Use iOS HTML5 fallback for reliable playback on iOS
      if (isIOSDevice.current) {
        return startPlaybackIOS(offset);
      }

      try {
        console.log("[Audio] Starting playback, pitch:", effectiveSemitones, "offset:", offset);
        const generation = playbackGenerationRef.current;
        const ctx = await ensureAudioContext();
        if (generation !== playbackGenerationRef.current) return;
        console.log("[Audio] AudioContext state:", ctx.state, "sampleRate:", ctx.sampleRate);
        
        if (ctx.state === "suspended") {
          console.log("[Audio] Context suspended, attempting resume...");
          await ctx.resume();
          console.log("[Audio] Context resumed, new state:", ctx.state);
        }
        
        const originalBuffer = originalBufferRef.current;

        if (!originalBuffer) {
          console.error("[Audio] No original buffer loaded");
          setError("Audio not loaded yet");
          return;
        }
        
        console.log("[Audio] Original buffer:", originalBuffer.duration, "sec,", originalBuffer.sampleRate, "Hz");

        // Process with both pitch shift and tempo change using SoundTouch
        // Tempo change via SoundTouch preserves pitch (time stretching)
        const tempo = playbackSpeed ?? 1.0;
        const buffer = await processAudioWithPitchShift(originalBuffer, effectiveSemitones, tempo);
        if (generation !== playbackGenerationRef.current) return;
        console.log("[Audio] Processed buffer ready:", buffer.duration, "sec (tempo:", tempo, ")");

        if (sourceNodeRef.current) {
          try {
            sourceNodeRef.current.stop();
          } catch {}
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        
        // Note: playbackRate is set to 1.0 because tempo is already applied via SoundTouch
        // This preserves pitch while changing speed
        source.playbackRate.value = 1.0;

        if (!gainNodeRef.current || gainNodeRef.current.context !== ctx) {
          gainNodeRef.current = ctx.createGain();
          gainNodeRef.current.connect(ctx.destination);
        }
        // Apply per-song gain (default 1.0 = neutral, no boost/reduction)
        const gainBoost = audioGain ?? 1.0;
        const finalGain = isMuted ? 0 : volume * gainBoost;
        gainNodeRef.current.gain.value = finalGain;
        console.log("[Audio] Gain set to:", finalGain, "volume:", volume, "boost:", gainBoost, "isIOS:", isIOSDevice.current);

        source.connect(gainNodeRef.current);

        source.onended = () => {
          console.log("[Audio] onended fired, isSeekingRef:", isSeekingRef.current, "isManualStopRef:", isManualStopRef.current);
          // Ignore if we're seeking or manually paused (source was stopped intentionally)
          if (isSeekingRef.current || isManualStopRef.current) {
            console.log("[Audio] Playback ended (ignored - seeking or manual stop)");
            isManualStopRef.current = false;
            return;
          }
          // Natural end of playback - reset to beginning
          console.log("[Audio] Playback ended naturally - resetting to 0");
          currentTimeRef.current = 0;
          isPlayingRef.current = false;
          setIsPlaying(false);
          setCurrentTime(0);
          pauseOffsetRef.current = 0;
          onPause?.();
        };

        sourceNodeRef.current = source;

        startTimeRef.current = ctx.currentTime - offset;

        console.log("[Audio] Starting source at offset:", offset);
        source.start(0, offset);
        // Initialize currentTimeRef to the starting offset
        currentTimeRef.current = offset;
        isPlayingRef.current = true;
        setIsPlaying(true);
        onPlay?.();
        
        console.log("[Audio] Playback started successfully");

        animationFrameRef.current = requestAnimationFrame(updateProgress);
      } catch (err) {
        console.error("[Audio] Error starting playback:", err);
        const msg = err instanceof Error ? err.message : String(err);
        setError("Failed to play: " + msg);
      }
    },
    [
      ensureAudioContext,
      effectiveSemitones,
      isMuted,
      volume,
      audioGain,
      playbackSpeed,
      onPlay,
      onPause,
      updateProgress,
      processAudioWithPitchShift,
      startPlaybackIOS,
    ]
  );

  // Update gain node in real-time when audioGain changes during playback
  useEffect(() => {
    const gainBoost = audioGain ?? 1.0;
    const finalGain = isMuted ? 0 : volume * gainBoost;
    console.log("[Audio] Gain effect triggered - gainBoost:", gainBoost, "finalGain:", finalGain, "isPlaying:", isPlaying, "gainNode exists:", !!gainNodeRef.current);
    
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = finalGain;
      console.log("[Audio] Gain node updated to:", finalGain);
    }
    
    // Also update HTML5 audio for iOS fallback
    if (html5AudioRef.current) {
      html5AudioRef.current.volume = isMuted ? 0 : Math.min(1, volume * gainBoost);
      console.log("[Audio] HTML5 audio volume updated to:", html5AudioRef.current.volume);
    }
  }, [audioGain, isMuted, volume]);

  // Auto-play when audio finishes loading if user already tapped play
  useEffect(() => {
    if (
      !isLoading &&
      playQueued &&
      !isPlaying &&
      !isProcessing &&
      !isTogglingRef.current &&
      !error &&
      originalBufferRef.current
    ) {
      setPlayQueued(false);
      isTogglingRef.current = true;
      void startPlayback(pauseOffsetRef.current).finally(() => {
        isTogglingRef.current = false;
      });
    }
  }, [isLoading, isPlaying, isProcessing, playQueued, error, startPlayback]);

  const stopPlayback = useCallback((forSeeking: boolean = false) => {
    // Mark as manual stop so onended handler knows to preserve position
    isManualStopRef.current = true;
    
    // Use currentTimeRef for reliable pause position (updated by animation frame)
    // This is more reliable than recalculating from audio context timing
    const pausePosition = currentTimeRef.current;
    console.log("[Audio] stopPlayback called, forSeeking:", forSeeking, "pausePosition from ref:", pausePosition);
    
    // Pause HTML5 audio if using iOS fallback
    if (useHtml5Fallback.current && html5AudioRef.current) {
      html5AudioRef.current.pause();
    }

    if (sourceNodeRef.current) {
      // Remove onended handler BEFORE stopping to prevent it from resetting position
      // This is necessary for both pause and seek operations
      sourceNodeRef.current.onended = null;
      try {
        sourceNodeRef.current.stop();
      } catch {}
      sourceNodeRef.current = null;
    }

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    // Save pause position (unless seeking, which sets its own position)
    if (!forSeeking) {
      pauseOffsetRef.current = pausePosition;
      setCurrentTime(pausePosition); // Keep slider at paused position
    }

    isPlayingRef.current = false;
    if (!forSeeking) {
      setIsPlaying(false);
      onPause?.();
    }
  }, [onPause]);

  const togglePlayPause = useCallback(async () => {
    if (isTogglingRef.current) return;
    if (isPlaying) {
      stopPlayback();
      return;
    }

    // Original and cached iPhone tracks can play in this exact user gesture.
    // They do not need the full Web Audio download/decode or a silent unlock.
    const tempo = playbackSpeed ?? 1;
    const iosReady = isIOSDevice.current && (
      (effectiveSemitones === 0 && tempo === 1) ||
      iosMp3BlobCache.has(`${src}_${effectiveSemitones}_${tempo.toFixed(1)}`)
    );
    if (iosReady) {
      setPlayQueued(false);
      isTogglingRef.current = true;
      try {
        await startPlayback(pauseOffsetRef.current);
      } finally {
        isTogglingRef.current = false;
      }
      return;
    }

    // Unlock audio output within the user gesture FIRST (critical for mobile).
    // This must run even when audio is still loading, otherwise the queued
    // auto-play fires outside a gesture and stays muted.
    if (isIOSDevice.current) {
      // iOS: unlock the SAME audio element that playback will reuse, by playing
      // a silent clip within this gesture. Reusing one unlocked element lets a
      // later queued auto-play call play() without a fresh gesture.
      if (!audioUnlockedRef.current && !audioUnlockPromiseRef.current) {
        try {
          if (!html5AudioRef.current) {
            const audio = new Audio();
            audio.preload = "auto";
            html5AudioRef.current = audio;
          }
          const el = html5AudioRef.current;
          el.src = SILENT_AUDIO_URI;
          el.volume = 0;
          currentAudioUrlRef.current = SILENT_AUDIO_URI;
          const generation = playbackGenerationRef.current;
          audioUnlockPromiseRef.current = waitForPlayback(el.play(), 2000)
            .then(() => {
              el.pause();
              if (generation === playbackGenerationRef.current && html5AudioRef.current === el) audioUnlockedRef.current = true;
            })
            .catch(() => {
              if (generation === playbackGenerationRef.current) audioUnlockPromiseRef.current = null;
            });
        } catch {}
      }
    } else {
      if (!audioContextRef.current || audioContextRef.current.state === "closed") {
        audioContextRef.current = getAudioContext();
      }
      if (audioContextRef.current.state === "suspended") {
        audioContextRef.current.resume().catch(console.error);
      }
    }

    // If audio is still loading, queue the play action - auto-plays when ready
    if (isLoading || isProcessing) {
      setPlayQueued(true);
      return;
    }

    isTogglingRef.current = true;

    try {
      if (isPlaying) {
        stopPlayback();
      } else {
        await startPlayback(pauseOffsetRef.current);
      }
    } finally {
      setTimeout(() => {
        isTogglingRef.current = false;
      }, 100);
    }
  }, [isPlaying, isLoading, isProcessing, startPlayback, stopPlayback, src, effectiveSemitones, playbackSpeed]);

  // Visual update only during drag - no playback changes
  const handleSeekChange = useCallback(
    (value: number[]) => {
      isSeekingRef.current = true;
      const newTime = value[0];
      currentTimeRef.current = newTime; // Update ref during seek
      setCurrentTime(newTime);
    },
    []
  );

  // Actual seek happens on commit (when user releases slider)
  const handleSeekCommit = useCallback(
    async (value: number[]) => {
      const newTime = value[0];
      setCurrentTime(newTime);

      // Use ref to check actual playing state (avoids stale closure)
      const wasPlaying = isPlayingRef.current;

      // Stop playback for seeking (pass true to prevent onPause and pauseOffset overwrite)
      if (wasPlaying) {
        stopPlayback(true);
      }

      // Set pauseOffsetRef to the new seek position
      pauseOffsetRef.current = newTime;

      // Update audio element position directly
      if (html5AudioRef.current) {
        html5AudioRef.current.currentTime = newTime;
      }

      // Allow progress updates again BEFORE restarting playback
      isSeekingRef.current = false;

      // Restart playback if was playing
      if (wasPlaying) {
        await startPlayback(newTime);
      }
    },
    [startPlayback, stopPlayback]
  );

  const handleVolumeChange = useCallback(
    (value: number[]) => {
      const newVolume = value[0];
      setVolume(newVolume);
      const gainBoost = audioGain ?? 1.0;
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = isMuted ? 0 : newVolume * gainBoost;
      }
      // iOS HTML5 Audio fallback - apply gain boost here too
      if (html5AudioRef.current) {
        // HTML5 audio volume is 0-1, so we need to clamp
        html5AudioRef.current.volume = isMuted ? 0 : Math.min(1, newVolume * gainBoost);
      }
    },
    [isMuted, audioGain]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const newMuted = !prev;
      const gainBoost = audioGain ?? 1.0;
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = newMuted ? 0 : volume * gainBoost;
      }
      // iOS HTML5 Audio fallback
      if (html5AudioRef.current) {
        html5AudioRef.current.volume = newMuted ? 0 : Math.min(1, volume * gainBoost);
      }
      return newMuted;
    });
  }, [volume, audioGain]);

  const adjustTranspose = useCallback(
    (delta: number) => {
      const newTranspose = Math.max(-12, Math.min(12, transpose + delta));
      onTransposeChange?.(newTranspose);
    },
    [transpose, onTransposeChange]
  );

  // Default gain is now 1.0 (neutral) to prevent distortion on loud tracks
  const currentGain = audioGain ?? 1.0;
  
  const adjustGain = useCallback(
    (delta: number) => {
      // Allow gain from 0.3 (for very loud tracks) to 2.0 (for quiet tracks)
      const newGain = Math.max(0.3, Math.min(2.0, currentGain + delta));
      const roundedGain = Math.round(newGain * 10) / 10; // Round to 1 decimal place
      
      // Immediately apply the gain change to any active audio
      const finalGain = isMuted ? 0 : volume * roundedGain;
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = finalGain;
        console.log("[Audio] Gain immediately applied:", finalGain);
      }
      if (html5AudioRef.current) {
        html5AudioRef.current.volume = Math.min(1, isMuted ? 0 : volume * roundedGain);
      }
      
      // Notify parent to save the new gain value
      onAudioGainChange?.(roundedGain);
    },
    [currentGain, onAudioGainChange, isMuted, volume]
  );

  // Playback speed control (0.5x to 1.5x, default 1.0x)
  const currentSpeed = playbackSpeed ?? 1.0;
  
  // Keep track of current position for tempo change restart
  const wasPlayingRef = useRef(false);
  
  const adjustSpeed = useCallback(
    (delta: number) => {
      // Allow speed from 0.5x (half speed for practice) to 1.5x (faster)
      const newSpeed = Math.max(0.5, Math.min(1.5, currentSpeed + delta));
      const roundedSpeed = Math.round(newSpeed * 10) / 10; // Round to 1 decimal place
      
      // Since tempo change requires re-processing with SoundTouch (to preserve pitch),
      // we need to stop and restart playback
      const wasPlaying = isPlayingRef.current;
      const currentPosition = currentTimeRef.current;
      
      if (wasPlaying) {
        // Stop current playback
        stopPlayback(false);
        wasPlayingRef.current = true;
      }
      
      // Notify parent of speed change (this will trigger re-render with new tempo)
      onPlaybackSpeedChange?.(roundedSpeed);
      
      // Restart playback with new tempo after a brief delay for state to update
      if (wasPlaying) {
        setTimeout(() => {
          // Adjust position for tempo change (if slowing down, we're earlier in the adjusted track)
          const adjustedPosition = currentPosition * (currentSpeed / roundedSpeed);
          startPlayback(Math.max(0, adjustedPosition));
          wasPlayingRef.current = false;
        }, 100);
      }
    },
    [currentSpeed, onPlaybackSpeedChange, stopPlayback, startPlayback]
  );

  // Spacebar to toggle play/pause
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle spacebar when not typing in an input
      if (e.code === "Space" && 
          !(e.target instanceof HTMLInputElement) && 
          !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        togglePlayPause();
      }
    };
    
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [togglePlayPause]);

  const exportTransposed = useCallback(async () => {
    if (!originalBufferRef.current || transpose === 0 || isExporting) return;

    setIsExporting(true);
    setError(null);

    try {
      toast({
        title: "Preparing export...",
        description: `Processing ${transpose > 0 ? "+" : ""}${transpose} semitones`,
      });

      // Try to use cached buffer first (from playback), otherwise process
      // For export, we only apply pitch shift, not tempo (export at normal speed)
      const exportCacheKey = `${srcRef.current}_${transpose}_1.0`;
      let processedBuffer = processedAudioCache.get(exportCacheKey);
      
      if (!processedBuffer) {
        processedBuffer = await processAudioWithPitchShift(
          originalBufferRef.current,
          transpose,
          1.0 // Export at normal speed
        );
      }

      // Debug logging
      console.log("Export - Buffer info:", {
        channels: processedBuffer.numberOfChannels,
        length: processedBuffer.length,
        sampleRate: processedBuffer.sampleRate,
        duration: processedBuffer.duration
      });

      // Verify the buffer has actual audio data and calculate stats
      const channelData = processedBuffer.getChannelData(0);
      let hasAudio = false;
      let maxSample = 0;
      let minSample = 0;
      let nonZeroCount = 0;
      
      for (let i = 0; i < channelData.length; i++) {
        const sample = channelData[i];
        if (Math.abs(sample) > 0.0001) {
          nonZeroCount++;
          if (!hasAudio) hasAudio = true;
        }
        if (sample > maxSample) maxSample = sample;
        if (sample < minSample) minSample = sample;
      }
      
      console.log("Export - Audio stats:", {
        hasAudio,
        nonZeroCount,
        totalSamples: channelData.length,
        maxSample,
        minSample,
        first10Samples: Array.from(channelData.slice(0, 10))
      });
      
      if (!hasAudio) {
        throw new Error("Audio processing failed. Try playing the audio first, then export.");
      }

      console.log("=== EXPORTING AS MP3 (v4 - breezystack/lamejs) ===");
      console.log("Sample rate:", processedBuffer.sampleRate, "Channels:", processedBuffer.numberOfChannels);
      
      toast({
        title: "Encoding MP3...",
        description: "This may take a moment for longer tracks",
      });

      const mp3Blob = audioBufferToMp3(processedBuffer);
      
      console.log("Export - MP3 blob created, size:", mp3Blob.size, "bytes, type:", mp3Blob.type);

      // Generate filename with transpose info
      const baseName = songTitle ? songTitle.replace(/[^a-zA-Z0-9]/g, '_') : 'track';
      const transposeLabel = transpose > 0 ? `+${transpose}` : `${transpose}`;
      const fileName = `${baseName}_transposed_${transposeLabel}_semitones.mp3`;

      // Create download link and trigger download
      const url = URL.createObjectURL(mp3Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast({
        title: "Export complete!",
        description: `Downloaded: ${fileName}`,
      });
    } catch (err) {
      console.error("Error exporting transposed audio:", err);
      const errorMessage = err instanceof Error ? err.message : "Failed to export transposed audio";
      setError(errorMessage);
      toast({
        title: "Export failed",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  }, [originalBufferRef, transpose, isExporting, songTitle, processAudioWithPitchShift, toast]);

  useEffect(() => {
    if (isPlaying && originalBufferRef.current && !isProcessing) {
      const currentOffset = pauseOffsetRef.current;
      stopPlayback();
      startPlayback(currentOffset);
    }
  }, [transpose]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  if (error) {
    return (
      <div className="px-6 py-3 border-b border-border bg-muted/30 text-destructive text-sm">
        {error}
      </div>
    );
  }

  // Shared controls for pitch/gain/speed/replace (used in both mobile expanded and desktop inline)
  const pitchGainSpeedControls = (compact: boolean = false) => {
    const btnSize = compact ? "h-7 w-7" : "h-8 w-8";
    const textSize = compact ? "text-xs" : "text-sm";
    const badgeClass = compact ? "px-1.5 text-xs min-w-[2rem] justify-center" : "px-2 min-w-[2.5rem] justify-center";
    const transposeBadgeClass = compact ? "px-1.5 text-xs min-w-[2.5rem] justify-center" : "px-2 min-w-[3.5rem] justify-center";
    
    return (
      <>
        <div className="flex items-center gap-1 flex-shrink-0">
          <Button size="icon" variant="outline" onClick={() => adjustTranspose(-1)} disabled={transpose <= -12 || isProcessing} data-testid="button-transpose-down" title="Transpose down" className={btnSize}>
            <span className={`${textSize} font-medium`}>-</span>
          </Button>
          <Badge variant={transpose === 0 ? "secondary" : "default"} className={transposeBadgeClass} data-testid="badge-transpose">
            {transpose > 0 ? `+${transpose}` : transpose}
          </Badge>
          <Button size="icon" variant="outline" onClick={() => adjustTranspose(1)} disabled={transpose >= 12 || isProcessing} data-testid="button-transpose-up" title="Transpose up" className={btnSize}>
            <span className={`${textSize} font-medium`}>+</span>
          </Button>
        </div>

        <div className={`${compact ? 'h-5' : 'h-6'} w-px bg-border`} />

        <div className="flex items-center gap-1 flex-shrink-0">
          <span className="text-xs text-muted-foreground mr-0.5">Gain:</span>
          <Button size="icon" variant="outline" onClick={() => adjustGain(-0.1)} disabled={currentGain <= 0.3} data-testid="button-gain-down" className={btnSize}>
            <span className={`${textSize} font-medium`}>-</span>
          </Button>
          <Badge variant={currentGain === 1.0 ? "secondary" : "default"} className={badgeClass} data-testid="badge-gain">
            {currentGain.toFixed(1)}x
          </Badge>
          <Button size="icon" variant="outline" onClick={() => adjustGain(0.1)} disabled={currentGain >= 2.0} data-testid="button-gain-up" className={btnSize}>
            <span className={`${textSize} font-medium`}>+</span>
          </Button>
        </div>

        <div className={`${compact ? 'h-5' : 'h-6'} w-px bg-border`} />

        <div className="flex items-center gap-1 flex-shrink-0">
          <span className="text-xs text-muted-foreground mr-0.5">Speed:</span>
          <Button size="icon" variant="outline" onClick={() => adjustSpeed(-0.1)} disabled={currentSpeed <= 0.5} data-testid="button-speed-down" className={btnSize}>
            <span className={`${textSize} font-medium`}>-</span>
          </Button>
          <Badge variant={currentSpeed === 1.0 ? "secondary" : "default"} className={badgeClass} data-testid="badge-speed">
            {currentSpeed.toFixed(1)}x
          </Badge>
          <Button size="icon" variant="outline" onClick={() => adjustSpeed(0.1)} disabled={currentSpeed >= 1.5} data-testid="button-speed-up" className={btnSize}>
            <span className={`${textSize} font-medium`}>+</span>
          </Button>
        </div>

        {transpose !== 0 && !isProcessing && !isExporting && !compact && (
          <Button size="sm" variant="outline" onClick={exportTransposed} disabled={isLoading || isProcessing || isExporting} data-testid="button-export-transposed" className="flex-shrink-0">
            <Download className="h-4 w-4 mr-1" />Export
          </Button>
        )}

        {(isProcessing || isExporting) && (
          <span className="text-xs text-muted-foreground flex-shrink-0">
            {isExporting ? "Exporting..." : `Processing... ${processingProgress}%`}
          </span>
        )}

        {(onReplaceAudio || onRemoveAudio) && (
          <>
            <div className={`${compact ? 'h-5' : 'h-6'} w-px bg-border`} />
            <div className="flex items-center gap-1 flex-shrink-0">
              {onReplaceAudio && (
                <Button size="icon" variant="ghost" onClick={onReplaceAudio} disabled={isUploadingAudio || isRemovingAudio} title="Replace backing track" data-testid="button-replace-backing-track" className={compact ? "h-7 w-7" : ""}>
                  {isUploadingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                </Button>
              )}
              {onRemoveAudio && (
                <Button size="icon" variant="ghost" onClick={onRemoveAudio} disabled={isRemovingAudio || isUploadingAudio} title="Remove backing track" data-testid="button-remove-backing-track" className={compact ? "h-7 w-7" : ""}>
                  {isRemovingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
              )}
            </div>
          </>
        )}
      </>
    );
  };

  return (
    <div className={`${isMobile ? 'px-2 py-1.5' : 'px-4 py-3'} border-b border-border bg-muted/30`}>
      <div className="flex items-center gap-2 flex-wrap">
        {!isMobile && (
          <Button size="icon" variant="ghost" onClick={() => handleSeekCommit([0])} disabled={isLoading || !duration} data-testid="button-audio-rewind" title="Restart from beginning" className="flex-shrink-0">
            <SkipBack className="h-4 w-4" />
          </Button>
        )}

        <Button
          size="icon"
          variant="outline"
          onClick={togglePlayPause}
          aria-label={isPlaying ? "Pause backing track" : playQueued ? "Playback queued" : "Play backing track"}
          title={playQueued ? "Will play automatically when ready" : isPlaying ? "Pause" : "Play"}
          data-testid="button-audio-play"
          className="flex-shrink-0"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin opacity-50" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>
        {playQueued && !error && (
          <span className="text-xs text-muted-foreground" role="status">
            Preparing track — will play automatically
          </span>
        )}

        <div className={`flex items-center gap-1 text-muted-foreground ${isMobile ? 'text-xs min-w-[60px]' : 'text-sm min-w-[80px]'}`}>
          <span>{formatTime(currentTime)}</span>
          <span>/</span>
          <span>{formatTime(duration)}</span>
        </div>

        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={handleSeekChange}
          onValueCommit={handleSeekCommit}
          className="flex-1 min-w-[60px]"
          disabled={isLoading || !duration}
          data-testid="slider-audio-progress"
        />

        {isMobile ? (
          <Button
            size="icon"
            variant={showMobileAudioControls ? "default" : "outline"}
            onClick={() => setShowMobileAudioControls(!showMobileAudioControls)}
            data-testid="button-toggle-audio-controls"
            title="Show/hide audio controls"
            className="flex-shrink-0"
          >
            <Settings className="h-4 w-4" />
          </Button>
        ) : (
          <>
            <Button size="icon" variant="ghost" onClick={toggleMute} data-testid="button-audio-mute" className="flex-shrink-0">
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            <div className="h-6 w-px bg-border" />
            {pitchGainSpeedControls(false)}
          </>
        )}
      </div>

      {/* Mobile expanded audio controls */}
      {isMobile && showMobileAudioControls && (
        <div className="flex flex-wrap items-center gap-2 pt-2 mt-1.5 border-t border-border">
          <Button size="icon" variant="ghost" onClick={() => handleSeekCommit([0])} disabled={isLoading || !duration} data-testid="button-audio-rewind-mobile" title="Restart from beginning" className="h-7 w-7">
            <SkipBack className="h-3 w-3" />
          </Button>
          <Button size="icon" variant="ghost" onClick={toggleMute} data-testid="button-audio-mute-mobile" className="h-7 w-7">
            {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
          </Button>
          {pitchGainSpeedControls(true)}
        </div>
      )}
    </div>
  );
}
