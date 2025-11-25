import { useState, useRef, useEffect, useCallback } from "react";
import { SoundTouch } from "soundtouch-ts";
import { Play, Pause, Volume2, VolumeX, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

interface PitchShiftedAudioProps {
  src: string;
  transpose: number;
  songId: string;
  onPlay?: () => void;
  onPause?: () => void;
  onTransposeChange?: (semitones: number) => void;
  onSaveTransposed?: () => void;
}

function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1;
  const bitDepth = 16;

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;

  const dataLength = buffer.length * blockAlign;
  const bufferLength = 44 + dataLength;

  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = buffer.getChannelData(channel)[i];
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

const isIOS = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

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
  songId,
  onPlay,
  onPause,
  onTransposeChange,
  onSaveTransposed,
}: PitchShiftedAudioProps) {
  const { toast } = useToast();
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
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
  const processedBufferCacheRef = useRef<Map<number, AudioBuffer>>(new Map());
  const startTimeRef = useRef<number>(0);
  const pauseOffsetRef = useRef<number>(0);
  const animationFrameRef = useRef<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const isIOSDevice = useRef(isIOS());

  const ensureAudioContext = useCallback(async () => {
    if (
      !audioContextRef.current ||
      audioContextRef.current.state === "closed"
    ) {
      audioContextRef.current = getAudioContext();
    }

    if (audioContextRef.current.state === "suspended") {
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
      semitones: number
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
      semitones: number
    ): Promise<Float32Array> => {
      if (semitones === 0) {
        return interleaved;
      }

      const st = new SoundTouch(sampleRate);
      const pitchRatio = Math.pow(2, semitones / 12);
      st.pitch = pitchRatio;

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

      return finalBuffer;
    },
    []
  );

  const processAudioWithPitchShift = useCallback(
    async (buffer: AudioBuffer, semitones: number): Promise<AudioBuffer> => {
      if (semitones === 0) {
        return buffer;
      }

      const cached = processedBufferCacheRef.current.get(semitones);
      if (cached) {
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

        if (isIOSDevice.current) {
          try {
            processedData = await processWithWorker(
              interleaved,
              sampleRate,
              channels,
              semitones
            );
          } catch (workerError) {
            console.warn("Worker failed on iOS, trying main thread:", workerError);
            try {
              processedData = await processOnMainThread(
                new Float32Array(interleaved),
                sampleRate,
                channels,
                semitones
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
            semitones
          );
        }

        const processedAudio = asPlanar(processedData, sampleRate, channels);

        processedBufferCacheRef.current.set(semitones, processedAudio);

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

      try {
        const ctx = await ensureAudioContext();

        const response = await fetch(src);
        if (!response.ok) throw new Error("Failed to fetch audio");

        const arrayBuffer = await response.arrayBuffer();

        const audioBuffer = await new Promise<AudioBuffer>((resolve, reject) => {
          ctx.decodeAudioData(
            arrayBuffer,
            (buffer) => resolve(buffer),
            (err) => reject(err || new Error("Failed to decode audio"))
          );
        });

        if (cancelled) return;

        originalBufferRef.current = audioBuffer;
        processedBufferCacheRef.current.clear();
        setDuration(audioBuffer.duration);
      } catch (err) {
        console.error("Error loading audio:", err);
        if (!cancelled) {
          setError("Failed to load audio");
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
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
        } catch {}
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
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
    if (audioContextRef.current && isPlaying) {
      const elapsed =
        audioContextRef.current.currentTime - startTimeRef.current;
      const bufferDuration =
        processedBufferCacheRef.current.get(transpose)?.duration ||
        originalBufferRef.current?.duration ||
        duration;

      setCurrentTime(Math.min(elapsed, bufferDuration));

      if (elapsed < bufferDuration) {
        animationFrameRef.current = requestAnimationFrame(updateProgress);
      } else {
        setIsPlaying(false);
        setCurrentTime(0);
        pauseOffsetRef.current = 0;
        onPause?.();
      }
    }
  }, [isPlaying, duration, transpose, onPause]);

  const startPlayback = useCallback(
    async (offset: number = 0) => {
      try {
        const ctx = await ensureAudioContext();
        const originalBuffer = originalBufferRef.current;

        if (!originalBuffer) return;

        const buffer = await processAudioWithPitchShift(originalBuffer, transpose);

        if (sourceNodeRef.current) {
          try {
            sourceNodeRef.current.stop();
          } catch {}
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;

        if (!gainNodeRef.current || gainNodeRef.current.context !== ctx) {
          gainNodeRef.current = ctx.createGain();
          gainNodeRef.current.connect(ctx.destination);
        }
        gainNodeRef.current.gain.value = isMuted ? 0 : volume;

        source.connect(gainNodeRef.current);

        source.onended = () => {
          setIsPlaying(false);
          setCurrentTime(0);
          pauseOffsetRef.current = 0;
          onPause?.();
        };

        sourceNodeRef.current = source;

        startTimeRef.current = ctx.currentTime - offset;

        source.start(0, offset);
        setIsPlaying(true);
        onPlay?.();

        animationFrameRef.current = requestAnimationFrame(updateProgress);
      } catch (err) {
        console.error("Error starting playback:", err);
        setError("Failed to play audio");
      }
    },
    [
      ensureAudioContext,
      transpose,
      isMuted,
      volume,
      onPlay,
      onPause,
      updateProgress,
      processAudioWithPitchShift,
    ]
  );

  const stopPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
      } catch {}
      sourceNodeRef.current = null;
    }

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (audioContextRef.current) {
      pauseOffsetRef.current =
        audioContextRef.current.currentTime - startTimeRef.current;
    }

    setIsPlaying(false);
    onPause?.();
  }, [onPause]);

  const togglePlayPause = useCallback(async () => {
    if (isLoading || isProcessing) return;

    if (isPlaying) {
      stopPlayback();
    } else {
      await startPlayback(pauseOffsetRef.current);
    }
  }, [isPlaying, isLoading, isProcessing, startPlayback, stopPlayback]);

  const handleSeek = useCallback(
    async (value: number[]) => {
      const newTime = value[0];
      setCurrentTime(newTime);
      pauseOffsetRef.current = newTime;

      if (isPlaying) {
        stopPlayback();
        await startPlayback(newTime);
      }
    },
    [isPlaying, startPlayback, stopPlayback]
  );

  const handleVolumeChange = useCallback(
    (value: number[]) => {
      const newVolume = value[0];
      setVolume(newVolume);
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = isMuted ? 0 : newVolume;
      }
    },
    [isMuted]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const newMuted = !prev;
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = newMuted ? 0 : volume;
      }
      return newMuted;
    });
  }, [volume]);

  const adjustTranspose = useCallback(
    (delta: number) => {
      const newTranspose = Math.max(-12, Math.min(12, transpose + delta));
      onTransposeChange?.(newTranspose);
    },
    [transpose, onTransposeChange]
  );

  const saveTransposed = useCallback(async () => {
    if (!originalBufferRef.current || transpose === 0 || isSaving) return;

    setIsSaving(true);
    setError(null);

    try {
      stopPlayback();

      toast({
        title: "Processing audio...",
        description: `Transposing ${transpose > 0 ? "+" : ""}${transpose} semitones`,
      });

      // Try to use cached buffer first (from playback), otherwise process
      let processedBuffer = processedBufferCacheRef.current.get(transpose);
      
      if (!processedBuffer) {
        processedBuffer = await processAudioWithPitchShift(
          originalBufferRef.current,
          transpose
        );
      }

      // Verify the buffer has actual audio data
      console.log("Processed buffer info:", {
        duration: processedBuffer.duration,
        length: processedBuffer.length,
        channels: processedBuffer.numberOfChannels,
        sampleRate: processedBuffer.sampleRate,
        fromCache: processedBufferCacheRef.current.has(transpose)
      });
      
      const channelData = processedBuffer.getChannelData(0);
      let hasAudio = false;
      let maxSample = 0;
      for (let i = 0; i < Math.min(channelData.length, 50000); i++) {
        const absVal = Math.abs(channelData[i]);
        if (absVal > maxSample) maxSample = absVal;
        if (absVal > 0.0001) {
          hasAudio = true;
        }
      }
      
      console.log("Audio data check:", { hasAudio, maxSample, firstSamples: Array.from(channelData.slice(0, 10)) });
      
      if (!hasAudio) {
        console.error("Processed audio buffer appears to be silent");
        throw new Error("Audio processing failed - buffer is empty. Try playing the audio first, then save.");
      }

      const wavBlob = audioBufferToWav(processedBuffer);
      console.log("WAV blob size:", wavBlob.size);

      const uploadRes = await fetch("/api/objects/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      
      if (!uploadRes.ok) {
        throw new Error("Failed to get upload URL");
      }
      
      const { uploadURL, objectPath } = await uploadRes.json();

      const uploadResponse = await fetch(uploadURL, {
        method: "PUT",
        body: wavBlob,
        headers: { "Content-Type": "audio/wav" },
      });

      if (!uploadResponse.ok) {
        throw new Error("Failed to upload transposed audio");
      }

      const updateResponse = await fetch(`/api/songs/${songId}/replace-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioObjectPath: objectPath,
          audioFileName: "transposed.wav",
          audioFileType: "wav",
        }),
      });

      if (!updateResponse.ok) {
        const errorData = await updateResponse.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to update song with transposed audio");
      }

      toast({
        title: "Audio saved!",
        description: "Transposed audio has been permanently saved.",
      });

      onSaveTransposed?.();
    } catch (err) {
      console.error("Error saving transposed audio:", err);
      const errorMessage = err instanceof Error ? err.message : "Failed to save transposed audio";
      setError(errorMessage);
      toast({
        title: "Save failed",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  }, [originalBufferRef, transpose, isSaving, songId, stopPlayback, processAudioWithPitchShift, onSaveTransposed, toast]);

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

  return (
    <div className="px-4 py-3 border-b border-border bg-muted/30">
      <div className="flex items-center gap-3 flex-wrap">
        <Button
          size="icon"
          variant="outline"
          onClick={togglePlayPause}
          disabled={isLoading || isProcessing}
          data-testid="button-audio-play"
          className="flex-shrink-0"
        >
          {isLoading || isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>

        <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-[80px]">
          <span>{formatTime(currentTime)}</span>
          <span>/</span>
          <span>{formatTime(duration)}</span>
        </div>

        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={handleSeek}
          className="flex-1 min-w-[100px]"
          disabled={isLoading || !duration}
          data-testid="slider-audio-progress"
        />

        <Button
          size="icon"
          variant="ghost"
          onClick={toggleMute}
          data-testid="button-audio-mute"
          className="flex-shrink-0"
        >
          {isMuted ? (
            <VolumeX className="h-4 w-4" />
          ) : (
            <Volume2 className="h-4 w-4" />
          )}
        </Button>

        <div className="h-6 w-px bg-border" />

        <div className="flex items-center gap-1 flex-shrink-0">
          <Button
            size="icon"
            variant="outline"
            onClick={() => adjustTranspose(-1)}
            disabled={transpose <= -12 || isProcessing}
            data-testid="button-transpose-down"
            title="Transpose down"
            className="h-8 w-8"
          >
            <span className="text-sm font-medium">-</span>
          </Button>

          <Badge
            variant={transpose === 0 ? "secondary" : "default"}
            className="px-2 min-w-[3.5rem] justify-center"
            data-testid="badge-transpose"
          >
            {transpose > 0 ? `+${transpose}` : transpose}
          </Badge>

          <Button
            size="icon"
            variant="outline"
            onClick={() => adjustTranspose(1)}
            disabled={transpose >= 12 || isProcessing}
            data-testid="button-transpose-up"
            title="Transpose up"
            className="h-8 w-8"
          >
            <span className="text-sm font-medium">+</span>
          </Button>
        </div>

        {transpose !== 0 && !isProcessing && !isSaving && (
          <Button
            size="sm"
            variant="default"
            onClick={saveTransposed}
            disabled={isLoading || isProcessing || isSaving}
            data-testid="button-save-transposed"
            title="Save transposed audio permanently"
            className="flex-shrink-0"
          >
            <Save className="h-4 w-4 mr-1" />
            Save
          </Button>
        )}

        {(isProcessing || isSaving) && (
          <span className="text-xs text-muted-foreground flex-shrink-0">
            {isSaving ? "Saving..." : `Processing... ${processingProgress}%`}
          </span>
        )}
      </div>
    </div>
  );
}
