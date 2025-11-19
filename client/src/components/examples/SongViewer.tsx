import SongViewer from "../SongViewer";

export default function SongViewerExample() {
  const mockSong = {
    id: "1",
    title: "Amazing Grace",
    fileName: "amazing-grace.pdf",
    fileUrl: "https://www.pdf995.com/samples/pdf.pdf",
    fileType: "pdf" as const,
    isFavorite: true,
  };

  return (
    <div className="h-screen w-full">
      <SongViewer song={mockSong} />
    </div>
  );
}
