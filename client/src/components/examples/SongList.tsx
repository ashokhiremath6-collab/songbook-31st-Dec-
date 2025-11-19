import SongList from "../SongList";

export default function SongListExample() {
  const mockSongs = [
    {
      id: "1",
      title: "Amazing Grace",
      fileName: "amazing-grace.pdf",
      fileUrl: "/songs/amazing-grace.pdf",
      fileType: "pdf" as const,
      isFavorite: true,
    },
    {
      id: "2",
      title: "Ave Maria",
      fileName: "ave-maria.pdf",
      fileUrl: "/songs/ave-maria.pdf",
      fileType: "pdf" as const,
      isFavorite: false,
    },
    {
      id: "3",
      title: "Bohemian Rhapsody",
      fileName: "bohemian.pdf",
      fileUrl: "/songs/bohemian.pdf",
      fileType: "pdf" as const,
      isFavorite: true,
    },
    {
      id: "4",
      title: "Canon in D",
      fileName: "canon.docx",
      fileUrl: "/songs/canon.docx",
      fileType: "docx" as const,
      isFavorite: false,
    },
  ];

  return (
    <div className="w-80 h-96 border border-border rounded-md overflow-hidden bg-sidebar">
      <SongList
        songs={mockSongs}
        activeSongId="2"
        onSelectSong={(song) => console.log("Selected:", song.title)}
        onToggleFavorite={(id) => console.log("Toggled favorite:", id)}
      />
    </div>
  );
}
