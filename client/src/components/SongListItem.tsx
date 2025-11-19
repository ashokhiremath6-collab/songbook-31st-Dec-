import { Star, FileText, FileType } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Song } from "@shared/schema";

interface SongListItemProps {
  song: Song;
  isActive: boolean;
  onSelect: (song: Song) => void;
  onToggleFavorite: (songId: string) => void;
}

export default function SongListItem({
  song,
  isActive,
  onSelect,
  onToggleFavorite,
}: SongListItemProps) {
  return (
    <button
      onClick={() => onSelect(song)}
      data-testid={`button-song-${song.id}`}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left hover-elevate active-elevate-2 border-b border-border transition-colors ${
        isActive ? "bg-sidebar-accent" : ""
      }`}
    >
      <Button
        size="icon"
        variant="ghost"
        className={`h-5 w-5 flex-shrink-0 ${
          song.isFavorite ? "text-yellow-500" : "text-muted-foreground"
        }`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(song.id);
        }}
        data-testid={`button-favorite-${song.id}`}
      >
        <Star className={`h-4 w-4 ${song.isFavorite ? "fill-current" : ""}`} />
      </Button>

      <div className="flex-1 min-w-0">
        <p
          className="font-medium text-sm truncate"
          data-testid={`text-title-${song.id}`}
        >
          {song.title}
        </p>
      </div>

      <Badge
        variant="secondary"
        className="flex-shrink-0 text-xs"
        data-testid={`badge-filetype-${song.id}`}
      >
        {song.fileType === "pdf" ? (
          <>
            <FileText className="h-3 w-3 mr-1" />
            PDF
          </>
        ) : (
          <>
            <FileType className="h-3 w-3 mr-1" />
            DOC
          </>
        )}
      </Badge>
    </button>
  );
}
