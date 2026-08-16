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
          className={`flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
            song.guitarType === "acoustic"
              ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
              : "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
          }`}
          data-testid={`badge-guitar-${song.id}`}
          title={song.guitarType === "acoustic" ? "Acoustic" : "Electric"}
        >
          {song.guitarType === "acoustic" ? "AC" : "EL"}
        </span>
      )}
      {song.tuning && (
        <span
          className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 max-w-[80px] truncate"
          data-testid={`badge-tuning-${song.id}`}
          title={`Tuning: ${song.tuning}`}
        >
          {song.tuning}
        </span>
      )}
    </button>
  );
}

export default memo(SongListItem);
