import { memo } from "react";
import { Star } from "lucide-react";
import type { Song } from "@shared/schema";

interface SongListItemProps {
  song: Song;
  isActive: boolean;
  onSelect: (song: Song) => void;
  onToggleFavorite: (songId: string) => void;
}

function SongListItem({
  song,
  isActive,
  onSelect,
  onToggleFavorite,
}: SongListItemProps) {
  return (
    <button
      onClick={() => onSelect(song)}
      data-testid={`button-song-${song.id}`}
      className={`w-full flex items-center gap-3 px-4 py-2 text-left hover-elevate active-elevate-2 border-b border-border transition-colors ${
        isActive ? "bg-sidebar-accent" : ""
      }`}
    >
      {song.isFavorite && (
        <div
          role="button"
          className="h-5 w-5 flex-shrink-0 cursor-pointer flex items-center justify-center text-red-500"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(song.id);
          }}
          data-testid={`button-favorite-${song.id}`}
        >
          <Star className="h-4 w-4 fill-current" />
        </div>
      )}

      <div className="flex-1 min-w-0">
        <p
          className="font-medium text-sm truncate"
          data-testid={`text-title-${song.id}`}
        >
          {song.title}
        </p>
      </div>

      {song.guitarType && (
        <span
          className={`flex-shrink-0 text-sm font-bold leading-none ${
            song.guitarType === "acoustic"
              ? "text-amber-600 dark:text-amber-400"
              : "text-blue-600 dark:text-blue-400"
          }`}
          data-testid={`badge-guitar-${song.id}`}
          title={song.guitarType === "acoustic" ? "Acoustic guitar" : "Electric guitar"}
        >
          {song.guitarType === "acoustic" ? "\u2731" : "\u26A1"}
        </span>
      )}
      {song.tuning && (
        <span
          className="flex-shrink-0 text-[11px] font-semibold leading-none text-purple-600 dark:text-purple-400 max-w-[80px] truncate"
          data-testid={`badge-tuning-${song.id}`}
          title={`Special tuning: ${song.tuning}`}
        >
          {"\u266F"} {song.tuning}
        </span>
      )}
    </button>
  );
}

export default memo(SongListItem);
