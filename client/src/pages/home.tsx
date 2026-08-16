import { useState, useMemo, useEffect, useCallback } from "react";
import { Plus, Music, Star, List, User, X, Guitar } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  const [searchQuery, setSearchQuery] = useState(() => {
    try { return localStorage.getItem("filter_searchQuery") ?? ""; } catch { return ""; }
  });
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(() => {
    try { return localStorage.getItem("filter_showFavoritesOnly") === "true"; } catch { return false; }
  });
  const [selectedArtist, setSelectedArtist] = useState<string | null>(() => {
    try { return localStorage.getItem("filter_selectedArtist"); } catch { return null; }
  });
  const [selectedGuitarType, setSelectedGuitarType] = useState<string | null>(() => {
    try { return localStorage.getItem("filter_selectedGuitarType"); } catch { return null; }
  });
  const [selectedTuning, setSelectedTuning] = useState<string | null>(() => {
    try { return localStorage.getItem("filter_selectedTuning"); } catch { return null; }
  });

  // Persist filters to localStorage whenever they change
  useEffect(() => {
    try { localStorage.setItem("filter_searchQuery", searchQuery); } catch {}
  }, [searchQuery]);
  useEffect(() => {
    try { localStorage.setItem("filter_showFavoritesOnly", String(showFavoritesOnly)); } catch {}
  }, [showFavoritesOnly]);
  useEffect(() => {
    try {
      if (selectedArtist === null) localStorage.removeItem("filter_selectedArtist");
      else localStorage.setItem("filter_selectedArtist", selectedArtist);
    } catch {}
  }, [selectedArtist]);
  useEffect(() => {
    try {
      if (selectedGuitarType === null) localStorage.removeItem("filter_selectedGuitarType");
      else localStorage.setItem("filter_selectedGuitarType", selectedGuitarType);
    } catch {}
  }, [selectedGuitarType]);
  useEffect(() => {
    try {
      if (selectedTuning === null) localStorage.removeItem("filter_selectedTuning");
      else localStorage.setItem("filter_selectedTuning", selectedTuning);
    } catch {}
  }, [selectedTuning]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);

  const { data: songs = [], isLoading } = useQuery<Song[]>({
    queryKey: ["/api/songs"],
  });

  // Keep selectedSong in sync with the latest data from the query.
  // React Query uses structural sharing, so unchanged song objects keep their
  // identity - a cheap reference check replaces an expensive deep compare.
  useEffect(() => {
    if (selectedSong && songs.length > 0) {
      const updatedSong = songs.find(s => s.id === selectedSong.id);
      if (updatedSong && updatedSong !== selectedSong) {
        setSelectedSong(updatedSong);
      }
    }
  }, [songs, selectedSong]);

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
      artist,
      audioFile,
    }: {
      file: File;
      title: string;
      artist?: string;
      audioFile?: File;
    }) => {
      console.log("Starting upload for:", title);
      
      // Force fresh read of file content to bypass browser caching
      const fileContent = await file.arrayBuffer();
      const freshFile = new Blob([fileContent], { type: file.type });
      
      console.log("Getting upload URL...");
      // Get upload URL and permanent object path for sheet music
      const uploadResponse = await apiRequest("POST", "/api/objects/upload");
      const { uploadURL, objectPath } = await uploadResponse.json();
      console.log("Got upload URL, uploading file...");

      // Upload sheet music file directly to object storage using signed URL with timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120000); // 2 minute timeout
      
      try {
        const fileUploadResponse = await fetch(uploadURL, {
          method: "PUT",
          body: freshFile,
          headers: {
            "Content-Type": file.type,
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!fileUploadResponse.ok) {
          console.error("File upload failed:", fileUploadResponse.status, fileUploadResponse.statusText);
          throw new Error(`Failed to upload file to storage: ${fileUploadResponse.status}`);
        }
        console.log("File uploaded successfully");
      } catch (error: any) {
        clearTimeout(timeoutId);
        if (error.name === 'AbortError') {
          throw new Error("Upload timed out - file may be too large");
        }
        throw error;
      }

      // Upload audio file if provided
      let audioObjectPath: string | undefined;
      let audioFileName: string | undefined;
      let audioFileType: string | undefined;

      if (audioFile) {
        console.log("Uploading audio file...");
        const audioUploadResponse = await apiRequest("POST", "/api/objects/upload");
        const { uploadURL: audioUploadURL, objectPath: audioPath } = await audioUploadResponse.json();

        const audioController = new AbortController();
        const audioTimeoutId = setTimeout(() => audioController.abort(), 120000);
        
        try {
          const audioFileUploadResponse = await fetch(audioUploadURL, {
            method: "PUT",
            body: audioFile,
            headers: {
              "Content-Type": audioFile.type,
            },
            signal: audioController.signal,
          });
          clearTimeout(audioTimeoutId);

          if (!audioFileUploadResponse.ok) {
            console.error("Audio upload failed:", audioFileUploadResponse.status);
            throw new Error("Failed to upload audio file to storage");
          }
          console.log("Audio file uploaded successfully");
        } catch (error: any) {
          clearTimeout(audioTimeoutId);
          if (error.name === 'AbortError') {
            throw new Error("Audio upload timed out - file may be too large");
          }
          throw error;
        }

        audioObjectPath = audioPath;
        audioFileName = audioFile.name;
        const extension = audioFile.name.split('.').pop()?.toLowerCase();
        audioFileType = extension || "mp3";
      }

      // Create song record using the permanent object paths
      console.log("Creating song record...");
      const fileType = file.type === "application/pdf" ? "pdf" : "docx";
      const createResponse = await apiRequest("POST", "/api/songs", {
        title,
        artist,
        fileName: file.name,
        objectPath,
        fileType,
        audioObjectPath,
        audioFileName,
        audioFileType,
      });
      
      if (!createResponse.ok) {
        const errorData = await createResponse.json();
        console.error("Song creation failed:", errorData);
        throw new Error(errorData.error || "Failed to create song record");
      }
      
      console.log("Song created successfully");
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

  // Get unique artists for the filter dropdown
  const uniqueArtists = useMemo(() => {
    const artists = songs
      .map((song) => song.artist)
      .filter((artist): artist is string => !!artist);
    return Array.from(new Set(artists)).sort();
  }, [songs]);

  // Get unique tunings for the filter dropdown
  const uniqueTunings = useMemo(() => {
    const tunings = songs
      .map((song) => song.tuning)
      .filter((tuning): tuning is string => !!tuning);
    return Array.from(new Set(tunings)).sort();
  }, [songs]);

  const filteredSongs = useMemo(() => {
    return songs.filter((song) => {
      const matchesSearch = song.title
        .toLowerCase()
        .includes(searchQuery.toLowerCase()) ||
        (song.artist?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false);
      const matchesFavorites = !showFavoritesOnly || song.isFavorite;
      const matchesArtist = !selectedArtist || song.artist === selectedArtist;
      const matchesGuitarType = !selectedGuitarType || song.guitarType === selectedGuitarType;
      const matchesTuning = !selectedTuning || song.tuning === selectedTuning;
      return matchesSearch && matchesFavorites && matchesArtist && matchesGuitarType && matchesTuning;
    });
  }, [songs, searchQuery, showFavoritesOnly, selectedArtist, selectedGuitarType, selectedTuning]);

  const toggleFavorite = toggleFavoriteMutation.mutate;
  const handleToggleFavorite = useCallback((songId: string) => {
    toggleFavorite(songId);
  }, [toggleFavorite]);

  const handleSelectSong = useCallback((song: Song) => {
    setSelectedSong(song);
  }, []);

  const handleUpload = (file: File, title: string, artist?: string, audioFile?: File) => {
    uploadMutation.mutate({ file, title, artist, audioFile });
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

          {/* Artist Filter */}
          {uniqueArtists.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <Select
                value={selectedArtist || "all"}
                onValueChange={(value) => setSelectedArtist(value === "all" ? null : value)}
              >
                <SelectTrigger className="w-full" data-testid="select-artist-filter">
                  <User className="h-4 w-4 mr-2 text-muted-foreground" />
                  <SelectValue placeholder="Filter by artist" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Artists</SelectItem>
                  {uniqueArtists.map((artist) => (
                    <SelectItem key={artist} value={artist}>
                      {artist}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedArtist && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSelectedArtist(null)}
                  data-testid="button-clear-artist-filter"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          )}

          {/* Guitar Type Filter */}
          <div className="mt-3 flex items-center gap-2">
            <Select
              value={selectedGuitarType || "all"}
              onValueChange={(value) => setSelectedGuitarType(value === "all" ? null : value)}
            >
              <SelectTrigger className="w-full" data-testid="select-guitar-type-filter">
                <Guitar className="h-4 w-4 mr-2 text-muted-foreground" />
                <SelectValue placeholder="Guitar type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Guitar Types</SelectItem>
                <SelectItem value="acoustic">Acoustic</SelectItem>
                <SelectItem value="electric">Electric</SelectItem>
              </SelectContent>
            </Select>
            {selectedGuitarType && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSelectedGuitarType(null)}
                data-testid="button-clear-guitar-type-filter"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          {/* Tuning Filter */}
          {uniqueTunings.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <Select
                value={selectedTuning || "all"}
                onValueChange={(value) => setSelectedTuning(value === "all" ? null : value)}
              >
                <SelectTrigger className="w-full" data-testid="select-tuning-filter">
                  <Music className="h-4 w-4 mr-2 text-muted-foreground" />
                  <SelectValue placeholder="Filter by tuning" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Tunings</SelectItem>
                  {uniqueTunings.map((tuning) => (
                    <SelectItem key={tuning} value={tuning}>
                      {tuning}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedTuning && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSelectedTuning(null)}
                  data-testid="button-clear-tuning-filter"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          )}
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
              onSelectSong={handleSelectSong}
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
