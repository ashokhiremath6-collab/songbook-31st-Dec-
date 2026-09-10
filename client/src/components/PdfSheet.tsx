import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PdfSheetProps {
  file: string;
  pageNumber: number;
  scale: number;
  onLoadSuccess: ({ numPages }: { numPages: number }) => void;
}

export default function PdfSheet({ file, pageNumber, scale, onLoadSuccess }: PdfSheetProps) {
  return (
    <Document
      file={file}
      onLoadSuccess={onLoadSuccess}
      loading={
        <div className="w-[600px] h-[800px] flex items-center justify-center" role="status">
          <p className="text-muted-foreground">Loading PDF...</p>
        </div>
      }
      error={
        <div className="w-[600px] h-[800px] flex items-center justify-center" role="alert">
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
  );
}