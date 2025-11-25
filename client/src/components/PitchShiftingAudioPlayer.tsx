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
  onTransposeChange: (transpose: number) => void;
  onPlay?: () => void;
  onPause?: () => void;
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
  onTransposeChange,
  onPlay,
  onPause,
}: PitchShiftingAudioPlayerProps) {
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const processedBufferRef = useRef<AudioBuffer | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedAtRef = useRef<number>(0);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const processedTransposeRef = useRef<number>(transpose);

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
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

  const startPlayback = useCallback((fromTime: number = 0) => {
    if (!processedBufferRef.current) return;

    stopPlayback();

    const ctx = getAudioContext();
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
  }, [getAudioContext, stopPlayback, onPlay, onPause]);

  useEffect(() => {
    let isCancelled = false;

    const loadAudio = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const ctx = getAudioContext();
        const response = await fetch(audioUrl);
        if (!response.ok) {
          throw new Error("Failed to fetch audio");
        }
        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

        if (isCancelled) return;

        originalBufferRef.current = audioBuffer;
        setDuration(audioBuffer.duration);

        if (transpose !== 0) {
          setIsProcessing(true);
          const processed = await processAudioWithPitchShift(audioBuffer, transpose);
          if (isCancelled) return;
          processedBufferRef.current = processed;
          processedTransposeRef.current = transpose;
          setIsProcessing(false);
        } else {
          processedBufferRef.current = audioBuffer;
          processedTransposeRef.current = 0;
        }

        setIsLoading(false);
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
  }, [audioUrl, getAudioContext, processAudioWithPitchShift, stopPlayback]);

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
      setIsProcessing(true);
      try {
        const processed = await processAudioWithPitchShift(originalBufferRef.current!, transpose);
        if (isCancelled) return;
        
        processedBufferRef.current = processed;
        processedTransposeRef.current = transpose;
        setIsProcessing(false);

        if (wasPlaying) {
          startPlayback(currentPos);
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
  }, [transpose, isPlaying, stopPlayback, startPlayback, processAudioWithPitchShift]);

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

  const togglePlayPause = useCallback(() => {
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
      startPlayback(pausedAtRef.current);
    }
  }, [isPlaying, stopPlayback, startPlayback, onPause]);

  const handleSeek = useCallback((value: number[]) => {
    const newTime = value[0];
    pausedAtRef.current = newTime;
    setCurrentTime(newTime);

    if (isPlaying) {
      startPlayback(newTime);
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
      <div className="flex items-center gap-3">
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
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={handleSeek}
          className="flex-1"
          disabled={isLoading}
          data-testid="slider-audio-seek"
        />

        <div className="h-6 w-px bg-border" />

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
