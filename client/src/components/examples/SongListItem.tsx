import SongListItem from "../SongListItem";

export default function SongListItemExample() {
  return (
    <div className="w-80">
      <SongListItem
        song={{
          id: "1",
          title: "Amazing Grace",
          fileName: "amazing-grace.pdf",
          fileUrl: "/songs/amazing-grace.pdf",
          fileType: "pdf",
          isFavorite: true,
        }}
        isActive={false}
        onSelect={(song) => console.log("Selected:", song.title)}
        onToggleFavorite={(id) => console.log("Toggled favorite:", id)}
      />
      <SongListItem
        song={{
          id: "2",
          title: "Ave Maria",
          fileName: "ave-maria.docx",
          fileUrl: "/songs/ave-maria.docx",
          fileType: "docx",
          isFavorite: false,
        }}
        isActive={true}
        onSelect={(song) => console.log("Selected:", song.title)}
        onToggleFavorite={(id) => console.log("Toggled favorite:", id)}
      />
    </div>
  );
}
