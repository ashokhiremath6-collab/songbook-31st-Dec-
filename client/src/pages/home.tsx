import { useState, useMemo } from "react";
import { Plus, Music, Star, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import SongList from "@/components/SongList";
import SongViewer from "@/components/SongViewer";
import SearchBar from "@/components/SearchBar";
import UploadDialog from "@/components/UploadDialog";
import EmptyState from "@/components/EmptyState";
import ThemeToggle from "@/components/ThemeToggle";
import type { Song } from "@shared/schema";

export default function Home() {
  //todo: remove mock functionality
  const [songs, setSongs] = useState<Song[]>([
    {
      id: "1",
      title: "Amazing Grace",
      fileName: "amazing-grace.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: true,
    },
    {
      id: "2",
      title: "Ave Maria",
      fileName: "ave-maria.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: false,
    },
    {
      id: "3",
      title: "Bohemian Rhapsody",
      fileName: "bohemian.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: true,
    },
    {
      id: "4",
      title: "Canon in D",
      fileName: "canon.docx",
      fileUrl: "/songs/canon.docx",
      fileType: "docx",
      isFavorite: false,
    },
    {
      id: "5",
      title: "Hallelujah",
      fileName: "hallelujah.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: true,
    },
    {
      id: "6",
      title: "Let It Be",
      fileName: "let-it-be.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: false,
    },
    {
      id: "7",
      title: "Moon River",
      fileName: "moon-river.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: false,
    },
    {
      id: "8",
      title: "What a Wonderful World",
      fileName: "wonderful-world.pdf",
      fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
      fileType: "pdf",
      isFavorite: true,
    },
  ]);

  const [selectedSong, setSelectedSong] = useState<Song | null>(songs[0]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);

  const filteredSongs = useMemo(() => {
    return songs.filter((song) => {
      const matchesSearch = song.title
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
      const matchesFavorites = !showFavoritesOnly || song.isFavorite;
      return matchesSearch && matchesFavorites;
    });
  }, [songs, searchQuery, showFavoritesOnly]);

  const handleToggleFavorite = (songId: string) => {
    setSongs((prev) =>
      prev.map((song) =>
        song.id === songId ? { ...song, isFavorite: !song.isFavorite } : song
      )
    );
  };

  const handleUpload = (file: File, title: string) => {
    //todo: remove mock functionality
    const newSong: Song = {
      id: Date.now().toString(),
      title,
      fileName: file.name,
      fileUrl: URL.createObjectURL(file),
      fileType: file.type === "application/pdf" ? "pdf" : "docx",
      isFavorite: false,
    };
    setSongs((prev) => [...prev, newSong]);
    setSelectedSong(newSong);
    console.log("Uploaded:", file, "as", title);
  };

  const favoriteCount = songs.filter((s) => s.isFavorite).length;

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar */}
      <div className="w-80 flex flex-col border-r border-sidebar-border bg-sidebar">
        {/* Sidebar Header */}
        <div className="p-4 border-b border-sidebar-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Music className="h-6 w-6 text-primary" />
              <h1 className="text-xl font-bold" data-testid="text-app-title">
                My Songbook
              </h1>
            </div>
            <ThemeToggle />
          </div>

          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search songs..."
          />

          <div className="flex items-center gap-2 mt-4">
            <Button
              variant={showFavoritesOnly ? "default" : "outline"}
              size="sm"
              className="flex-1"
              onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
              data-testid="button-filter-favorites"
            >
              <Star
                className={`h-4 w-4 mr-2 ${showFavoritesOnly ? "fill-current" : ""}`}
              />
              Favorites
              {favoriteCount > 0 && (
                <Badge variant="secondary" className="ml-2">
                  {favoriteCount}
                </Badge>
              )}
            </Button>
            <Button
              variant={!showFavoritesOnly ? "default" : "outline"}
              size="sm"
              className="flex-1"
              onClick={() => setShowFavoritesOnly(false)}
              data-testid="button-filter-all"
            >
              <List className="h-4 w-4 mr-2" />
              All
              <Badge variant="secondary" className="ml-2">
                {songs.length}
              </Badge>
            </Button>
          </div>
        </div>

        {/* Song List */}
        <div className="flex-1 overflow-hidden">
          {filteredSongs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center">
              {searchQuery ? (
                <>
                  <Music className="h-12 w-12 text-muted-foreground mb-3" />
                  <p className="text-sm text-muted-foreground">
                    No songs found for "{searchQuery}"
                  </p>
                </>
              ) : showFavoritesOnly ? (
                <>
                  <Star className="h-12 w-12 text-muted-foreground mb-3" />
                  <p className="text-sm text-muted-foreground">
                    No favorite songs yet
                  </p>
                </>
              ) : null}
            </div>
          ) : (
            <SongList
              songs={filteredSongs}
              activeSongId={selectedSong?.id || null}
              onSelectSong={setSelectedSong}
              onToggleFavorite={handleToggleFavorite}
            />
          )}
        </div>

        {/* Add Song Button */}
        <div className="p-4 border-t border-sidebar-border">
          <Button
            className="w-full"
            onClick={() => setUploadDialogOpen(true)}
            data-testid="button-add-song"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Song
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden">
        {selectedSong ? (
          <SongViewer song={selectedSong} />
        ) : songs.length === 0 ? (
          <EmptyState onAddSong={() => setUploadDialogOpen(true)} />
        ) : (
          <div className="flex items-center justify-center h-full p-8 text-center">
            <div>
              <Music className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
              <p className="text-lg text-muted-foreground">
                Select a song to view
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Upload Dialog */}
      <UploadDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        onUpload={handleUpload}
      />
    </div>
  );
}
