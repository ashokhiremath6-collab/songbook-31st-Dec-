import { Music, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EmptyStateProps {
  onAddSong: () => void;
  isSearch?: boolean;
  searchQuery?: string;
}

export default function EmptyState({
  onAddSong,
  isSearch = false,
  searchQuery = "",
}: EmptyStateProps) {
  if (isSearch) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full p-8 text-center"
        data-testid="empty-search"
      >
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Music className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="text-lg font-semibold mb-2">No songs found</h3>
        <p className="text-sm text-muted-foreground max-w-sm mb-6">
          No songs match "{searchQuery}". Try a different search term.
        </p>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center justify-center h-full p-8 text-center"
      data-testid="empty-songbook"
    >
      <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
        <Music className="h-10 w-10 text-primary" />
      </div>
      <h2 className="text-2xl font-bold mb-3">Your Songbook is Empty</h2>
      <p className="text-muted-foreground max-w-md mb-8">
        Start building your digital sheet music collection by adding your first
        song. Upload PDFs or Word documents to get started.
      </p>
      <Button onClick={onAddSong} size="lg" data-testid="button-add-first">
        <Upload className="h-4 w-4 mr-2" />
        Add Your First Song
      </Button>
    </div>
  );
}
