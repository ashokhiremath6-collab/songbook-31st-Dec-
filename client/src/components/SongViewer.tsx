import { useState, useEffect } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, Maximize2, Trash2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { Song } from "@shared/schema";
import mammoth from "mammoth";
import DOMPurify from "dompurify";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface SongViewerProps {
  song: Song;
  onDelete: (songId: string) => void;
  onBack: () => void;
}

export default function SongViewer({ song, onDelete, onBack }: SongViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [docHtml, setDocHtml] = useState<string>("");
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [docError, setDocError] = useState<string>("");

  useEffect(() => {
    if (song.fileType === "docx") {
      setIsLoadingDoc(true);
      setDocError("");
      setDocHtml("");

      fetch(song.fileUrl)
        .then((response) => {
          if (!response.ok) {
            throw new Error("Failed to fetch document");
          }
          return response.arrayBuffer();
        })
        .then((arrayBuffer) => {
          const bytes = new Uint8Array(arrayBuffer);
          if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
            throw new Error(
              "Invalid Word document format. Please ensure you uploaded a valid .docx file."
            );
          }
          return mammoth.convertToHtml({ arrayBuffer });
        })
        .then((result) => {
          const sanitizedHtml = DOMPurify.sanitize(result.value);
          setDocHtml(sanitizedHtml);
          setIsLoadingDoc(false);
        })
        .catch((error) => {
          console.error("Error loading Word document:", error);
          const errorMessage =
            error.message ||
            "Failed to load Word document. The file may be corrupted or in an unsupported format.";
          setDocError(errorMessage);
          setIsLoadingDoc(false);
        });
    }
  }, [song.fileUrl, song.fileType]);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
    setNumPages(numPages);
    setPageNumber(1);
  }

  const handleZoomIn = () => setScale((prev) => Math.min(prev + 0.2, 2.5));
  const handleZoomOut = () => setScale((prev) => Math.max(prev - 0.2, 0.5));

  if (song.fileType === "docx") {
    return (
      <div className="flex flex-col h-full">
        {/* Audio player - shown at top if backing track exists */}
        {song.audioFileUrl && (
          <div className="px-6 py-3 border-b border-border bg-muted/30">
            <audio 
              controls 
              className="w-full" 
              data-testid="audio-player"
              preload="metadata"
            >
              <source src={song.audioFileUrl} type={`audio/${song.audioFileType || 'mpeg'}`} />
              Your browser does not support the audio element.
            </audio>
          </div>
        )}

        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card">
          <div className="flex items-center gap-3">
            {/* Back button - only visible on mobile */}
            <Button
              size="icon"
              variant="ghost"
              onClick={onBack}
              className="md:hidden"
              data-testid="button-back-mobile"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            
            <div>
              <h2 className="text-lg font-semibold" data-testid="text-song-title">
                {song.title}
              </h2>
              <p className="text-sm text-muted-foreground">Word Document</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="outline"
              asChild
              data-testid="button-download-doc"
            >
              <a href={song.fileUrl} download={song.fileName}>
                <Download className="h-4 w-4" />
              </a>
            </Button>
            
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  data-testid="button-delete-song"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Song</AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to delete "{song.title}"? This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => onDelete(song.id)}
                    data-testid="button-confirm-delete"
                    className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2"
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-muted/30 p-6">
          {isLoadingDoc ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-muted-foreground">Loading Word document...</p>
            </div>
          ) : docError ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <p className="text-destructive text-center max-w-md">{docError}</p>
              <Button asChild variant="outline">
                <a href={song.fileUrl} download={song.fileName}>
                  <Download className="h-4 w-4 mr-2" />
                  Download File
                </a>
              </Button>
            </div>
          ) : !docHtml ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <p className="text-muted-foreground text-center max-w-md">
                The document appears to be empty or could not be converted.
              </p>
              <Button asChild variant="outline">
                <a href={song.fileUrl} download={song.fileName}>
                  <Download className="h-4 w-4 mr-2" />
                  Download File
                </a>
              </Button>
            </div>
          ) : (
            <div className="max-w-4xl mx-auto bg-white shadow-lg p-12">
              <div
                className="font-mono text-sm whitespace-pre-wrap leading-relaxed dark:text-gray-900"
                dangerouslySetInnerHTML={{ __html: docHtml }}
                data-testid="doc-content"
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Audio player - shown at top if backing track exists */}
      {song.audioFileUrl && (
        <div className="px-6 py-3 border-b border-border bg-muted/30">
          <audio 
            controls 
            className="w-full" 
            data-testid="audio-player"
            preload="metadata"
          >
            <source src={song.audioFileUrl} type={`audio/${song.audioFileType || 'mpeg'}`} />
            Your browser does not support the audio element.
          </audio>
        </div>
      )}

      <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          {/* Back button - only visible on mobile */}
          <Button
            size="icon"
            variant="ghost"
            onClick={onBack}
            className="md:hidden"
            data-testid="button-back-mobile"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          
          <div>
            <h2 className="text-lg font-semibold" data-testid="text-song-title">
              {song.title}
            </h2>
            <p className="text-sm text-muted-foreground">
              Page {pageNumber} of {numPages}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="icon"
            variant="outline"
            onClick={handleZoomOut}
            disabled={scale <= 0.5}
            data-testid="button-zoom-out"
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            onClick={handleZoomIn}
            disabled={scale >= 2.5}
            data-testid="button-zoom-in"
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            onClick={() => window.open(song.fileUrl, "_blank")}
            data-testid="button-fullscreen"
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            asChild
            data-testid="button-download-pdf"
          >
            <a href={song.fileUrl} download={song.fileName}>
              <Download className="h-4 w-4" />
            </a>
          </Button>
          
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="icon"
                variant="outline"
                data-testid="button-delete-song"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Song</AlertDialogTitle>
                <AlertDialogDescription>
                  Are you sure you want to delete "{song.title}"? This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => onDelete(song.id)}
                  data-testid="button-confirm-delete"
                  className="bg-destructive text-destructive-foreground hover-elevate active-elevate-2"
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-muted/30 flex items-start justify-center p-6">
        <div className="bg-white shadow-lg">
          <Document
            file={song.fileUrl}
            onLoadSuccess={onDocumentLoadSuccess}
            loading={
              <div className="w-[600px] h-[800px] flex items-center justify-center">
                <p className="text-muted-foreground">Loading PDF...</p>
              </div>
            }
            error={
              <div className="w-[600px] h-[800px] flex items-center justify-center">
                <p className="text-destructive">Failed to load PDF</p>
              </div>
            }
          >
            <Page
              pageNumber={pageNumber}
              scale={scale}
              renderTextLayer={true}
              renderAnnotationLayer={true}
            />
          </Document>
        </div>
      </div>

      {numPages > 1 && (
        <div className="flex items-center justify-center gap-4 px-6 py-4 border-t border-border bg-card">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPageNumber((prev) => Math.max(prev - 1, 1))}
            disabled={pageNumber <= 1}
            data-testid="button-prev-page"
          >
            <ChevronLeft className="h-4 w-4 mr-1" />
            Previous
          </Button>
          <span className="text-sm">
            Page {pageNumber} of {numPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setPageNumber((prev) => Math.min(prev + 1, numPages))
            }
            disabled={pageNumber >= numPages}
            data-testid="button-next-page"
          >
            Next
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      )}
    </div>
  );
}
