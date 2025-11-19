import EmptyState from "../EmptyState";

export default function EmptyStateExample() {
  return (
    <div className="space-y-8">
      <div className="h-96 border border-border rounded-md">
        <EmptyState onAddSong={() => console.log("Add song clicked")} />
      </div>
      <div className="h-96 border border-border rounded-md">
        <EmptyState
          onAddSong={() => console.log("Add song clicked")}
          isSearch={true}
          searchQuery="Beatles"
        />
      </div>
    </div>
  );
}
