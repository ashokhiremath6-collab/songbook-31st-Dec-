import { useState, useEffect, useRef } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, Maximize2, Trash2, ArrowLeft, Type, Maximize, Star } from "lucide-react";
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
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// Helper function to detect if a line is likely a chord line
function isChordLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  
  // Common chord patterns
  const chordPattern = /^[A-G](#|b)?(m|maj|min|aug|dim|sus)?\d?(\/?[A-G](#|b)?)?$/;
  
  // Split by spaces and check what percentage are chords or empty
  const parts = line.split(/\s+/).filter(p => p.length > 0);
  if (parts.length === 0) return false;
  
  let chordCount = 0;
  for (const part of parts) {
    if (chordPattern.test(part)) {
      chordCount++;
    }
  }
  
  // If more than 50% of non-empty parts are chords, it's likely a chord line
  return chordCount / parts.length > 0.5;
}

// Character atom for rendering - each character with optional chord above
interface CharAtom {
  char: string;
  chord?: string;
  isSpace: boolean;
}

// Parse document text into structured lines with per-character chord mapping
function parseDocumentLines(text: string): Array<{ type: 'lyric' | 'text', content: string, atoms?: CharAtom[] }> {
  const lines = text.split('\n');
  const result: Array<{ type: 'lyric' | 'text', content: string, atoms?: CharAtom[] }> = [];
  const chordPattern = /^[A-G](#|b)?(m|maj|min|aug|dim|sus)?\d?(\/?[A-G](#|b)?)?$/;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // Check if line has chords and non-chord text
    // Could be: "Am        EmLike somebody" or "Gm      Dm      Oh how could this be"
    const hasChord = chordPattern.test(line.split(/\s+/)[0]);
    const hasNonChordText = /[a-z]{2,}/i.test(line); // At least 2 letters in a row = likely lyrics
    
    if (hasChord && hasNonChordText) {
      // Parse line character by character to extract chords and find lyric start
      let chordPositions: Array<{ pos: number, chord: string }> = [];
      let lyricStart = -1;
      let i_char = 0;
      
      while (i_char < line.length) {
        // Skip spaces
        if (line[i_char] === ' ') {
          i_char++;
          continue;
        }
        
        // Try to match a chord at this position
        const chordMatch = line.substring(i_char).match(/^[A-G](#|b)?(m|maj|min|aug|dim|sus)?\d?(\/?[A-G](#|b)?)?/);
        if (chordMatch) {
          const chord = chordMatch[0];
          const chordEndIdx = i_char + chord.length;
          const nextChar = line[chordEndIdx];
          
          // Record this chord's position
          chordPositions.push({ pos: i_char, chord });
          
          // Check if lyrics start immediately after this chord (no space)
          if (nextChar && nextChar !== ' ') {
            // Lyrics start here
            lyricStart = chordEndIdx;
            break;
          } else {
            // Continue looking for more chords
            i_char = chordEndIdx;
          }
        } else {
          // Hit something that's not a chord - lyrics must start here
          lyricStart = i_char;
          break;
        }
      }
      
      if (lyricStart >= 0) {
        const lyricText = line.substring(lyricStart);
        
        // Build chord map - map each chord to its position relative to lyric start
        const chordMap = new Map<number, string>();
        for (const { pos, chord } of chordPositions) {
          // Position relative to where lyrics start
          const relativePos = pos - lyricStart;
          if (relativePos >= 0) {
            chordMap.set(relativePos, chord);
          } else {
            // Chord is before lyric start - map it to position 0
            chordMap.set(0, chord);
          }
        }
        
        // Convert lyric line to character atoms
        const atoms: CharAtom[] = [];
        for (let charIdx = 0; charIdx < lyricText.length; charIdx++) {
          const char = lyricText[charIdx];
          atoms.push({
            char,
            chord: chordMap.get(charIdx),
            isSpace: char === ' '
          });
        }
        
        result.push({
          type: 'lyric',
          content: lyricText,
          atoms
        });
        continue;
      }
    }
    
    const isChord = isChordLine(line);
    
    if (isChord) {
      // This is a pure chord line - look for the next non-empty line as lyrics
      let lyricLineIndex = i + 1;
      let lyricLine: string | null = null;
      
      // Skip empty lines to find the lyric line
      while (lyricLineIndex < lines.length) {
        if (lines[lyricLineIndex].trim()) {
          // Found a non-empty line
          // Check if it's another chord line or actual lyrics
          if (!isChordLine(lines[lyricLineIndex]) && !/[A-G](#|b)?(m|maj|min|aug|dim|sus)?\d?[a-z]/i.test(lines[lyricLineIndex])) {
            lyricLine = lines[lyricLineIndex];
            break;
          } else {
            // It's another chord line, not lyrics
            break;
          }
        }
        lyricLineIndex++;
      }
      
      if (lyricLine) {
        // Extract chord positions by character index
        const chordMap = new Map<number, string>();
        let currentPos = 0;
        const parts = line.split(/(\s+)/); // Split but keep whitespace
        
        for (const part of parts) {
          if (part.trim() && chordPattern.test(part.trim())) {
            chordMap.set(currentPos, part.trim());
          }
          currentPos += part.length;
        }
        
        // Convert lyric line to character atoms
        const atoms: CharAtom[] = [];
        for (let charIdx = 0; charIdx < lyricLine.length; charIdx++) {
          const char = lyricLine[charIdx];
          atoms.push({
            char,
            chord: chordMap.get(charIdx),
            isSpace: char === ' '
          });
        }
        
        result.push({
          type: 'lyric',
          content: lyricLine,
          atoms
        });
        
        // Skip all lines up to and including the lyric line
        i = lyricLineIndex;
      } else {
        // Chord line without lyrics - render as regular text
        result.push({
          type: 'text',
          content: line
        });
      }
    } else {
      // Regular text line
      result.push({
        type: 'text',
        content: line
      });
    }
  }
  
  // Auto-detect and collapse excessive vertical spacing by removing consecutive empty lines
  // Keep at most one empty line between content sections
  const optimized: typeof result = [];
  let consecutiveEmpty = 0;
  
  for (const item of result) {
    const isEmpty = !item.content.trim();
    
    if (isEmpty) {
      consecutiveEmpty++;
      // Only keep the first empty line in a sequence (for section spacing)
      if (consecutiveEmpty === 1) {
        optimized.push(item);
      }
      // Skip additional consecutive empty lines to reduce vertical spacing
    } else {
      consecutiveEmpty = 0;
      optimized.push(item);
    }
  }
  
  return optimized;
}

interface SongViewerProps {
  song: Song;
  onDelete: (songId: string) => void;
  onToggleFavorite: (songId: string) => void;
  onBack: () => void;
}

export default function SongViewer({ song, onDelete, onToggleFavorite, onBack }: SongViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [docText, setDocText] = useState<string>("");
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [docError, setDocError] = useState<string>("");
  const [textSize, setTextSize] = useState<number>(18);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (song.fileType === "docx") {
      setIsLoadingDoc(true);
      setDocError("");
      setDocText("");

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
          return mammoth.extractRawText({ arrayBuffer });
        })
        .then((result) => {
          setDocText(result.value);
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
              onClick={() => setTextSize((prev) => Math.max(prev - 2, 12))}
              disabled={textSize <= 12}
              data-testid="button-text-smaller"
              title="Smaller text"
            >
              <Type className="h-3 w-3" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              onClick={() => setTextSize((prev) => Math.min(prev + 2, 24))}
              disabled={textSize >= 24}
              data-testid="button-text-larger"
              title="Larger text"
            >
              <Type className="h-5 w-5" />
            </Button>
            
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
          ) : !docText ? (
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
            <div 
              ref={contentRef}
              className="w-full max-w-full bg-white shadow-lg p-4 md:p-8"
            >
              <div
                className="font-mono dark:text-gray-900"
                style={{ fontSize: `${textSize}px`, lineHeight: '1.3' }}
                data-testid="doc-content"
              >
                {parseDocumentLines(docText).map((line, lineIndex) => {
                  if (line.type === 'lyric' && line.atoms && line.atoms.length > 0) {
                    // Calculate space needed for chords above (chord font size + line height + minimal margin)
                    const chordHeight = Math.max(12, textSize - 2) * 1.2 + 2;
                    
                    // Render lyric line with per-character chord mapping
                    return (
                      <div 
                        key={lineIndex} 
                        className="flex flex-wrap mb-0.5" 
                        style={{ 
                          gap: '0'
                        }}
                      >
                        {line.atoms.map((atom, atomIndex) => (
                          <div
                            key={atomIndex}
                            className="inline-flex flex-col items-start"
                            style={{ 
                              width: '1ch',
                              flex: '0 0 1ch',
                              position: 'relative',
                              whiteSpace: 'pre',
                              paddingTop: `${chordHeight}px`
                            }}
                          >
                            {/* Chord above character - positioned absolutely so it doesn't affect column width */}
                            {atom.chord && (
                              <div 
                                className="text-blue-600 font-semibold whitespace-nowrap absolute"
                                style={{ 
                                  fontSize: `${Math.max(12, textSize - 2)}px`,
                                  lineHeight: '1.2',
                                  top: `${chordHeight - (Math.max(12, textSize - 2) * 1.2 + 2)}px`,
                                  left: '0'
                                }}
                              >
                                {atom.chord}
                              </div>
                            )}
                            {/* Character - render space as nbsp to maintain width */}
                            <div>
                              {atom.isSpace ? '\u00A0' : atom.char}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  } else {
                    // Regular text line (section headers, empty lines, etc.)
                    return (
                      <div key={lineIndex} className="whitespace-pre-wrap break-words mb-0.5">
                        {line.content || '\u00A0'}
                      </div>
                    );
                  }
                })}
              </div>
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

          <Button
            size="icon"
            variant={song.isFavorite ? "default" : "outline"}
            onClick={() => onToggleFavorite(song.id)}
            data-testid="button-toggle-favorite"
          >
            <Star className={`h-4 w-4 ${song.isFavorite ? "fill-current text-red-500" : ""}`} />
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
