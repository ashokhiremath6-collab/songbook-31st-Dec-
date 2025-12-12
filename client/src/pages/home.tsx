import { useState, useMemo } from "react";
import { Plus, Music, Star, List } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import SongList from "@/components/SongList";
import SongViewer from "@/components/SongViewer";
import SearchBar from "@/components/SearchBar";
import UploadDialog from "@/components/UploadDialog";
import EmptyState from "@/components/EmptyState";
import ThemeToggle from "@/components/ThemeToggle";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Song } from "@shared/schema";

export default function Home() {
  const { toast } = useToast();
  const [selectedSong, setSelectedSong] = useState<Song | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);

  const { data: songs = [], isLoading } = useQuery<Song[]>({
    queryKey: ["/api/songs"],
  });

  const toggleFavoriteMutation = useMutation({
    mutationFn: async (songId: string) => {
      const response = await apiRequest("POST", `/api/songs/${songId}/favorite`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to update favorite status",
        variant: "destructive",
      });
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async ({
      file,
      title,
      audioFile,
      audioFile2,
    }: {
      file: File;
      title: string;
      audioFile?: File;
      audioFile2?: File;
    }) => {
      // Force fresh read of file content to bypass browser caching
      const fileContent = await file.arrayBuffer();
      const freshFile = new Blob([fileContent], { type: file.type });
      
      // Get upload URL and permanent object path for sheet music
      const uploadResponse = await apiRequest("POST", "/api/objects/upload");
      const { uploadURL, objectPath } = await uploadResponse.json();

      // Upload sheet music file directly to object storage using signed URL
      const fileUploadResponse = await fetch(uploadURL, {
        method: "PUT",
        body: freshFile,
        headers: {
          "Content-Type": file.type,
        },
      });

      if (!fileUploadResponse.ok) {
        throw new Error("Failed to upload file to storage");
      }

      // Upload audio file if provided
      let audioObjectPath: string | undefined;
      let audioFileName: string | undefined;
      let audioFileType: string | undefined;

      if (audioFile) {
        const audioUploadResponse = await apiRequest("POST", "/api/objects/upload");
        const { uploadURL: audioUploadURL, objectPath: audioPath } = await audioUploadResponse.json();

        const audioFileUploadResponse = await fetch(audioUploadURL, {
          method: "PUT",
          body: audioFile,
          headers: {
            "Content-Type": audioFile.type,
          },
        });

        if (!audioFileUploadResponse.ok) {
          throw new Error("Failed to upload audio file to storage");
        }

        audioObjectPath = audioPath;
        audioFileName = audioFile.name;
        const extension = audioFile.name.split('.').pop()?.toLowerCase();
        audioFileType = extension || "mp3";
      }

      // Upload second audio file if provided
      let audioObjectPath2: string | undefined;
      let audioFileName2: string | undefined;
      let audioFileType2: string | undefined;

      if (audioFile2) {
        const audio2UploadResponse = await apiRequest("POST", "/api/objects/upload");
        const { uploadURL: audio2UploadURL, objectPath: audio2Path } = await audio2UploadResponse.json();

        const audio2FileUploadResponse = await fetch(audio2UploadURL, {
          method: "PUT",
          body: audioFile2,
          headers: {
            "Content-Type": audioFile2.type,
          },
        });

        if (!audio2FileUploadResponse.ok) {
          throw new Error("Failed to upload second audio file to storage");
        }

        audioObjectPath2 = audio2Path;
        audioFileName2 = audioFile2.name;
        const extension2 = audioFile2.name.split('.').pop()?.toLowerCase();
        audioFileType2 = extension2 || "mp3";
      }

      // Create song record using the permanent object paths
      const fileType = file.type === "application/pdf" ? "pdf" : "docx";
      const createResponse = await apiRequest("POST", "/api/songs", {
        title,
        fileName: file.name,
        objectPath,
        fileType,
        audioObjectPath,
        audioFileName,
        audioFileType,
        audioObjectPath2,
        audioFileName2,
        audioFileType2,
      });
      
      if (!createResponse.ok) {
        const errorData = await createResponse.json();
        throw new Error(errorData.error || "Failed to create song record");
      }
      
      return createResponse.json();
    },
    onSuccess: (newSong: Song) => {
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      setSelectedSong(newSong);
      toast({
        title: "Success",
        description: "Song uploaded successfully",
      });
    },
    onError: (error: any) => {
      const errorMessage =
        error?.message ||
        (typeof error === 'string' ? error : "Failed to upload song");
      toast({
        title: "Upload Failed",
        description: errorMessage,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (songId: string) => {
      const response = await apiRequest("DELETE", `/api/songs/${songId}`);
      if (!response.ok) {
        throw new Error("Failed to delete song");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/songs"] });
      setSelectedSong(null);
      toast({
        title: "Success",
        description: "Song deleted successfully",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete song",
        variant: "destructive",
      });
    },
  });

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
    toggleFavoriteMutation.mutate(songId);
  };

  const handleUpload = (file: File, title: string, audioFile?: File, audioFile2?: File) => {
    uploadMutation.mutate({ file, title, audioFile, audioFile2 });
    setUploadDialogOpen(false);
  };

  const handleDelete = (songId: string) => {
    deleteMutation.mutate(songId);
  };

  const favoriteCount = songs.filter((s) => s.isFavorite).length;

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar - hidden when song is selected */}
      <div className={`w-80 flex flex-col border-r border-sidebar-border bg-sidebar ${
        selectedSong ? "hidden" : "flex"
      }`}>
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
            disabled={uploadMutation.isPending}
          >
            <Plus className="h-4 w-4 mr-2" />
            {uploadMutation.isPending ? "Uploading..." : "Add Song"}
          </Button>
        </div>
      </div>

      {/* Main Content - full width on mobile when song is selected */}
      <div className="flex-1 overflow-hidden">
        {selectedSong ? (
          <SongViewer 
            song={selectedSong} 
            onDelete={handleDelete}
            onToggleFavorite={handleToggleFavorite}
            onBack={() => setSelectedSong(null)}
          />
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
