import { useState, useRef, useEffect, useCallback } from "react";
import { SoundTouch } from "soundtouch-ts";
import { Play, Pause, Volume2, VolumeX, Loader2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

interface PitchShiftedAudioProps {
  src: string;
  transpose: number;
  songId: string;
  songTitle?: string;
  onPlay?: () => void;
  onPause?: () => void;
  onTransposeChange?: (semitones: number) => void;
}

function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;

  const dataLength = buffer.length * blockAlign;
  const bufferLength = 44 + dataLength;

  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  // Write WAV header
  // "RIFF" chunk descriptor
  view.setUint8(0, 0x52); // R
  view.setUint8(1, 0x49); // I
  view.setUint8(2, 0x46); // F
  view.setUint8(3, 0x46); // F
  view.setUint32(4, 36 + dataLength, true); // File size - 8
  view.setUint8(8, 0x57);  // W
  view.setUint8(9, 0x41);  // A
  view.setUint8(10, 0x56); // V
  view.setUint8(11, 0x45); // E

  // "fmt " sub-chunk
  view.setUint8(12, 0x66); // f
  view.setUint8(13, 0x6d); // m
  view.setUint8(14, 0x74); // t
  view.setUint8(15, 0x20); // (space)
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, format, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * blockAlign, true); // ByteRate
  view.setUint16(32, blockAlign, true); // BlockAlign
  view.setUint16(34, bitDepth, true); // BitsPerSample

  // "data" sub-chunk
  view.setUint8(36, 0x64); // d
  view.setUint8(37, 0x61); // a
  view.setUint8(38, 0x74); // t
  view.setUint8(39, 0x61); // a
  view.setUint32(40, dataLength, true); // Subchunk2Size

  // Write interleaved audio data
  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = buffer.getChannelData(channel)[i];
      // Clamp sample to [-1, 1] range
      const clamped = Math.max(-1, Math.min(1, sample));
      // Convert to 16-bit signed integer with proper rounding
      // For negative values: multiply by 32768 (0x8000)
      // For positive values: multiply by 32767 (0x7FFF)
      let int16: number;
      if (clamped < 0) {
        int16 = Math.round(clamped * 32768);
      } else {
        int16 = Math.round(clamped * 32767);
      }
      // Clamp to valid int16 range
      int16 = Math.max(-32768, Math.min(32767, int16));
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
  songTitle,
  onPlay,
  onPause,
  onTransposeChange,
}: PitchShiftedAudioProps) {
  const { toast } = useToast();
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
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
      let processedBuffer = processedBufferCacheRef.current.get(transpose);
      
      if (!processedBuffer) {
        processedBuffer = await processAudioWithPitchShift(
          originalBufferRef.current,
          transpose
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

      const wavBlob = audioBufferToWav(processedBuffer);
      
      console.log("Export - WAV blob size:", wavBlob.size, "bytes");
      
      // Verify WAV blob has reasonable size (header + samples)
      const expectedMinSize = 44 + (processedBuffer.length * processedBuffer.numberOfChannels * 2);
      console.log("Export - Expected min size:", expectedMinSize, "bytes");

      // Generate filename with transpose info
      const baseName = songTitle ? songTitle.replace(/[^a-zA-Z0-9]/g, '_') : 'track';
      const transposeLabel = transpose > 0 ? `+${transpose}` : `${transpose}`;
      const fileName = `${baseName}_transposed_${transposeLabel}_semitones.wav`;

      // Create download link and trigger download
      const url = URL.createObjectURL(wavBlob);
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

        {transpose !== 0 && !isProcessing && !isExporting && (
          <Button
            size="sm"
            variant="outline"
            onClick={exportTransposed}
            disabled={isLoading || isProcessing || isExporting}
            data-testid="button-export-transposed"
            title="Download transposed audio file"
            className="flex-shrink-0"
          >
            <Download className="h-4 w-4 mr-1" />
            Export
          </Button>
        )}

        {(isProcessing || isExporting) && (
          <span className="text-xs text-muted-foreground flex-shrink-0">
            {isExporting ? "Exporting..." : `Processing... ${processingProgress}%`}
          </span>
        )}
      </div>
    </div>
  );
}
