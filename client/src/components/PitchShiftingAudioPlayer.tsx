import { useRef, useState, useEffect, useCallback } from "react";
import { Play, Pause, Minus, Plus, RotateCcw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";

interface PitchShiftingAudioPlayerProps {
  audioUrl: string;
  audioType: string;
  transpose: number;
  onTransposeChange: (transpose: number) => void;
  onPlay?: () => void;
  onPause?: () => void;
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
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedAtRef = useRef<number>(0);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }, []);

  const stopPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (e) {
        // Ignore errors when stopping
      }
      sourceNodeRef.current = null;
    }
  }, []);

  const startPlayback = useCallback((fromTime: number = 0) => {
    if (!audioBufferRef.current) return;

    stopPlayback();

    const ctx = getAudioContext();
    const source = ctx.createBufferSource();
    source.buffer = audioBufferRef.current;
    
    // Use detune for pitch shifting (100 cents = 1 semitone)
    source.detune.value = transpose * 100;
    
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

    const offset = Math.max(0, Math.min(fromTime, audioBufferRef.current.duration - 0.01));
    source.start(0, offset);
    setIsPlaying(true);
    onPlay?.();
  }, [getAudioContext, stopPlayback, transpose, onPlay, onPause]);

  // Load audio on mount or URL change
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

        audioBufferRef.current = audioBuffer;
        setDuration(audioBuffer.duration);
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
  }, [audioUrl, getAudioContext, stopPlayback]);

  // Apply transpose changes in real-time while playing
  useEffect(() => {
    if (sourceNodeRef.current) {
      sourceNodeRef.current.detune.value = transpose * 100;
    }
  }, [transpose]);

  // Update current time during playback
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
          disabled={isLoading}
          data-testid="button-audio-play-pause"
        >
          {isLoading ? (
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
            disabled={transpose <= -12}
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
            {getTransposeLabel(transpose)}
          </Badge>

          <Button
            size="icon"
            variant="outline"
            onClick={() => adjustTranspose(1)}
            disabled={transpose >= 12}
            data-testid="button-transpose-up"
            title="Transpose up 1 semitone"
          >
            <Plus className="h-4 w-4" />
          </Button>

          <Button
            size="icon"
            variant="outline"
            onClick={resetTranspose}
            disabled={transpose === 0}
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
