import { Storage } from "@google-cloud/storage";

export class FileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileValidationError";
    Object.setPrototypeOf(this, FileValidationError.prototype);
  }
}

export async function validateUploadedFile(
  bucketName: string,
  objectName: string,
  storage: Storage
): Promise<{ fileType: "pdf" | "docx" | "mp3" | "wav" | "m4a" | "ogg" }> {
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    throw new FileValidationError("Uploaded file not found");
  }

  const [metadata] = await file.getMetadata();
  const fileSize = typeof metadata.size === 'number' ? metadata.size : parseInt(metadata.size || "0", 10);

  if (fileSize === 0) {
    throw new FileValidationError("Uploaded file is empty");
  }

  if (fileSize > 50 * 1024 * 1024) {
    throw new FileValidationError("File size exceeds 50MB limit");
  }

  const stream = file.createReadStream({ start: 0, end: 11 });
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }

  const header = Buffer.concat(chunks);

  if (header.length < 4) {
    throw new FileValidationError("File is too small to be valid");
  }

  if (header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46) {
    return { fileType: "pdf" };
  }

  if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04) {
    return { fileType: "docx" };
  }

  if (header.length >= 3 && header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33) {
    return { fileType: "mp3" };
  }

  if (header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0) {
    return { fileType: "mp3" };
  }

  if (header.length >= 12 && 
      header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
      header[8] === 0x57 && header[9] === 0x41 && header[10] === 0x56 && header[11] === 0x45) {
    return { fileType: "wav" };
  }

  if (header.length >= 8 && 
      header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70) {
    const subtype = String.fromCharCode(header[8], header[9], header[10], header[11]);
    if (subtype === 'M4A ' || subtype === 'mp42' || subtype === 'isom') {
      return { fileType: "m4a" };
    }
  }

  if (header.length >= 4 && 
      header[0] === 0x4f && header[1] === 0x67 && header[2] === 0x67 && header[3] === 0x53) {
    return { fileType: "ogg" };
  }

  throw new FileValidationError(
    "Invalid file format. Only PDF, DOCX, and audio files (MP3, WAV, M4A, OGG) are supported."
  );
}
