import { useMemo } from "react";
import SongListItem from "./SongListItem";
import type { Song } from "@shared/schema";
import { ScrollArea } from "@/components/ui/scroll-area";

interface SongListProps {
  songs: Song[];
  activeSongId: string | null;
  onSelectSong: (song: Song) => void;
  onToggleFavorite: (songId: string) => void;
}

export default function SongList({
  songs,
  activeSongId,
  onSelectSong,
  onToggleFavorite,
}: SongListProps) {
  const groupedSongs = useMemo(() => {
    const sorted = [...songs].sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    );

    const groups: Record<string, Song[]> = {};
    sorted.forEach((song) => {
      const firstLetter = song.title[0].toUpperCase();
      if (!groups[firstLetter]) {
        groups[firstLetter] = [];
      }
      groups[firstLetter].push(song);
    });

    return groups;
  }, [songs]);

  const letters = Object.keys(groupedSongs).sort();

  return (
    <ScrollArea className="h-full">
      <div className="pb-4">
        {letters.map((letter) => (
          <div key={letter} data-testid={`section-${letter}`}>
            <div className="sticky top-0 z-10 bg-sidebar px-4 py-2 border-b border-sidebar-border">
              <h3 className="text-xs font-semibold tracking-wider uppercase text-muted-foreground">
                {letter}
              </h3>
            </div>
            <div>
              {groupedSongs[letter].map((song) => (
                <SongListItem
                  key={song.id}
                  song={song}
                  isActive={song.id === activeSongId}
                  onSelect={onSelectSong}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </ScrollArea>
  );
}
