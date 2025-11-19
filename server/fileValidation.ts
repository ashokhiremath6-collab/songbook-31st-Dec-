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
): Promise<{ fileType: "pdf" | "docx" }> {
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

  const stream = file.createReadStream({ start: 0, end: 7 });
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

  throw new FileValidationError(
    "Invalid file format. Only PDF and DOCX files are supported. " +
    "Please ensure your file is a valid Word document (.docx) or PDF."
  );
}
