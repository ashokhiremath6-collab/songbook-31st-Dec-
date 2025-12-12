import { useState, useRef, useEffect } from "react";
import { Upload, FileText, X, Music } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

interface UploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpload: (file: File, title: string, audioFile?: File, audioFile2?: File) => void;
}

export default function UploadDialog({
  open,
  onOpenChange,
  onUpload,
}: UploadDialogProps) {
  const { toast } = useToast();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedAudioFile, setSelectedAudioFile] = useState<File | null>(null);
  const [selectedAudioFile2, setSelectedAudioFile2] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef2 = useRef<HTMLInputElement>(null);

  // Reset file inputs when dialog opens to prevent browser caching
  useEffect(() => {
    if (open) {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (audioInputRef.current) {
        audioInputRef.current.value = "";
      }
      if (audioInputRef2.current) {
        audioInputRef2.current.value = "";
      }
      setSelectedFile(null);
      setSelectedAudioFile(null);
      setSelectedAudioFile2(null);
      setTitle("");
    }
  }, [open]);

  const validateFile = (file: File): boolean => {
    const validTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];

    if (!validTypes.includes(file.type)) {
      toast({
        title: "Invalid file type",
        description: "Please upload a PDF or Word document (.docx)",
        variant: "destructive",
      });
      return false;
    }

    const maxSize = 50 * 1024 * 1024;
    if (file.size > maxSize) {
      toast({
        title: "File too large",
        description: "Please upload a file smaller than 50MB",
        variant: "destructive",
      });
      return false;
    }

    return true;
  };

  const validateAudioFile = (file: File): boolean => {
    const validTypes = [
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/x-wav",
      "audio/x-m4a",
      "audio/m4a",
      "audio/ogg",
    ];

    if (!validTypes.includes(file.type)) {
      toast({
        title: "Invalid audio file type",
        description: "Please upload an MP3, WAV, M4A, or OGG file",
        variant: "destructive",
      });
      return false;
    }

    const maxSize = 50 * 1024 * 1024;
    if (file.size > maxSize) {
      toast({
        title: "Audio file too large",
        description: "Please upload an audio file smaller than 50MB",
        variant: "destructive",
      });
      return false;
    }

    return true;
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (validateFile(file)) {
        setSelectedFile(file);
        if (!title) {
          setTitle(file.name.replace(/\.[^/.]+$/, ""));
        }
      }
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (validateFile(file)) {
        setSelectedFile(file);
        if (!title) {
          setTitle(file.name.replace(/\.[^/.]+$/, ""));
        }
      }
    }
  };

  const handleAudioFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (validateAudioFile(file)) {
        setSelectedAudioFile(file);
      }
    }
  };

  const handleAudioFile2Select = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (validateAudioFile(file)) {
        setSelectedAudioFile2(file);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFile && title) {
      onUpload(selectedFile, title, selectedAudioFile || undefined, selectedAudioFile2 || undefined);
      setSelectedFile(null);
      setSelectedAudioFile(null);
      setSelectedAudioFile2(null);
      setTitle("");
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-upload">
        <DialogHeader>
          <DialogTitle>Add New Song</DialogTitle>
          <DialogDescription>
            Upload a PDF or Word document of your sheet music
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div
            className={`border-2 border-dashed rounded-md p-8 text-center transition-colors ${
              dragActive
                ? "border-primary bg-primary/5"
                : "border-border hover-elevate"
            }`}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            data-testid="dropzone-upload"
          >
            {selectedFile ? (
              <div className="flex items-center justify-center gap-3">
                <FileText className="h-8 w-8 text-primary" />
                <div className="flex-1 text-left">
                  <p className="font-medium text-sm">{selectedFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  }}
                  data-testid="button-clear-file"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div>
                <Upload className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
                <p className="text-sm font-medium mb-1">
                  Drag and drop your file here
                </p>
                <p className="text-xs text-muted-foreground mb-4">
                  or click to browse
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx"
                  onChange={handleFileSelect}
                  className="hidden"
                  id="file-upload"
                  data-testid="input-file"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    document.getElementById("file-upload")?.click()
                  }
                  data-testid="button-browse"
                >
                  Browse Files
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="song-title">Song Title</Label>
            <Input
              id="song-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter song title"
              required
              data-testid="input-title"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="audio-upload">Backing Track 1 (optional)</Label>
            <div className="flex items-center gap-2">
              {selectedAudioFile ? (
                <div className="flex-1 flex items-center gap-2 px-3 py-2 border rounded-md bg-muted/50">
                  <Music className="h-4 w-4 text-primary" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{selectedAudioFile.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(selectedAudioFile.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setSelectedAudioFile(null);
                      if (audioInputRef.current) {
                        audioInputRef.current.value = "";
                      }
                    }}
                    data-testid="button-clear-audio"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept=".mp3,.wav,.m4a,.ogg,audio/*"
                    onChange={handleAudioFileSelect}
                    className="hidden"
                    id="audio-upload"
                    data-testid="input-audio"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      document.getElementById("audio-upload")?.click()
                    }
                    className="w-full"
                    data-testid="button-browse-audio"
                  >
                    <Music className="h-4 w-4 mr-2" />
                    Choose Audio File
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="audio-upload-2">Backing Track 2 (optional)</Label>
            <div className="flex items-center gap-2">
              {selectedAudioFile2 ? (
                <div className="flex-1 flex items-center gap-2 px-3 py-2 border rounded-md bg-muted/50">
                  <Music className="h-4 w-4 text-primary" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{selectedAudioFile2.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(selectedAudioFile2.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setSelectedAudioFile2(null);
                      if (audioInputRef2.current) {
                        audioInputRef2.current.value = "";
                      }
                    }}
                    data-testid="button-clear-audio-2"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <input
                    ref={audioInputRef2}
                    type="file"
                    accept=".mp3,.wav,.m4a,.ogg,audio/*"
                    onChange={handleAudioFile2Select}
                    className="hidden"
                    id="audio-upload-2"
                    data-testid="input-audio-2"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      document.getElementById("audio-upload-2")?.click()
                    }
                    className="w-full"
                    data-testid="button-browse-audio-2"
                  >
                    <Music className="h-4 w-4 mr-2" />
                    Choose Audio File
                  </Button>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Upload MP3, WAV, M4A, or OGG files (max 50MB each)
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              data-testid="button-cancel"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!selectedFile || !title}
              data-testid="button-submit"
            >
              Add Song
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
