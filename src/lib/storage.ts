import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl as getS3PresignedUrl } from "@aws-sdk/s3-request-presigner";
import { signHmac, verifyHmac } from "./crypto";
import { prisma } from "./prisma";
import { decryptSecretPayload } from "./crypto";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 MB

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const ALLOWED_DOCUMENT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

function getLocalStorageRoot(): string {
  const dir = process.env.LOCAL_STORAGE_PATH || "./storage";
  return path.resolve(process.cwd(), dir);
}

interface S3Config {
  driver?: string;
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

async function getActiveS3Config(): Promise<S3Config | null> {
  if (process.env.STORAGE_DRIVER === "s3" && process.env.S3_BUCKET) {
    return {
      driver: "s3",
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || "auto",
      bucket: process.env.S3_BUCKET,
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    };
  }
  try {
    const integ = await prisma.integration.findUnique({
      where: { provider: "STORAGE" },
    });
    if (integ?.isEnabled && integ.encryptedConfig) {
      const cfg = decryptSecretPayload<S3Config>(integ.encryptedConfig);
      if (cfg.driver === "s3" && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey) {
        return cfg;
      }
    }
  } catch {
    // Fallback to local storage if DB/integration unavailable
  }
  return null;
}

function buildS3Client(cfg: S3Config): S3Client {
  return new S3Client({
    region: cfg.region || "auto",
    endpoint: cfg.endpoint || undefined,
    forcePathStyle: Boolean(cfg.endpoint),
    credentials: {
      accessKeyId: cfg.accessKeyId || "",
      secretAccessKey: cfg.secretAccessKey || "",
    },
  });
}

/**
 * Strips ALL EXIF, GPS, XMP, and IPTC metadata from uploaded images.
 * Auto-orients based on EXIF orientation BEFORE stripping metadata so
 * mobile photos stay upright without retaining any GPS/camera tags.
 */
export async function stripExifAndNormalizeImage(
  buffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new Error(`Unsupported image type: ${mimeType}`);
  }
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Image exceeds maximum allowed size of 10 MB.");
  }

  const pipeline = sharp(buffer, { failOn: "error" }).rotate(); // auto-orient

  // By NOT calling .withMetadata(), sharp strips all EXIF, GPS, IPTC, XMP!
  if (mimeType === "image/png") {
    const out = await pipeline.png({ compressionLevel: 8 }).toBuffer();
    return { buffer: out, mimeType: "image/png" };
  }
  if (mimeType === "image/webp") {
    const out = await pipeline.webp({ quality: 86 }).toBuffer();
    return { buffer: out, mimeType: "image/webp" };
  }
  const out = await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  return { buffer: out, mimeType: "image/jpeg" };
}

export function sanitizeFolderPrefix(folder: string): string {
  return folder.replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+|\/+$/g, "") || "misc";
}

export async function saveUploadedFile(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  folder: string;
  isImageOnly?: boolean;
}): Promise<{
  fileKey: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}> {
  let finalBuffer = params.buffer;
  let finalMime = params.mimeType;

  if (params.isImageOnly && !ALLOWED_IMAGE_MIMES.has(params.mimeType)) {
    throw new Error("Only JPEG, PNG, and WebP images are permitted.");
  }
  if (!ALLOWED_DOCUMENT_MIMES.has(params.mimeType)) {
    throw new Error(`File type ${params.mimeType} is not allowed.`);
  }
  if (params.buffer.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error("File exceeds maximum allowed size of 20 MB.");
  }

  // Always strip EXIF/GPS metadata from any image upload
  if (ALLOWED_IMAGE_MIMES.has(params.mimeType)) {
    const stripped = await stripExifAndNormalizeImage(params.buffer, params.mimeType);
    finalBuffer = stripped.buffer;
    finalMime = stripped.mimeType;
  }

  const safeFolder = sanitizeFolderPrefix(params.folder);
  const ext =
    path.extname(params.originalName).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12) ||
    (finalMime === "image/jpeg" ? ".jpg" : finalMime === "image/png" ? ".png" : "");
  const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
  const fileKey = `${safeFolder}/${uniqueName}`;

  const s3Cfg = await getActiveS3Config();
  if (s3Cfg?.bucket) {
    const s3 = buildS3Client(s3Cfg);
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Cfg.bucket,
        Key: fileKey,
        Body: finalBuffer,
        ContentType: finalMime,
      })
    );
  } else {
    const root = getLocalStorageRoot();
    const targetPath = path.resolve(root, fileKey);
    if (!targetPath.startsWith(root)) {
      throw new Error("Invalid storage path.");
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, finalBuffer);
  }

  return {
    fileKey,
    fileName: path.basename(params.originalName).slice(0, 180) || uniqueName,
    mimeType: finalMime,
    fileSize: finalBuffer.byteLength,
  };
}

export async function readStoredFile(fileKey: string): Promise<Buffer> {
  const s3Cfg = await getActiveS3Config();
  if (s3Cfg?.bucket) {
    const s3 = buildS3Client(s3Cfg);
    const res = await s3.send(
      new GetObjectCommand({ Bucket: s3Cfg.bucket, Key: fileKey })
    );
    const chunks: Uint8Array[] = [];
    const body = res.Body as AsyncIterable<Uint8Array>;
    for await (const chunk of body) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  const root = getLocalStorageRoot();
  const targetPath = path.resolve(root, fileKey);
  if (!targetPath.startsWith(root)) {
    throw new Error("Invalid file key.");
  }
  return fs.readFile(targetPath);
}

export async function deleteStoredFile(fileKey: string): Promise<void> {
  const s3Cfg = await getActiveS3Config();
  if (s3Cfg?.bucket) {
    const s3 = buildS3Client(s3Cfg);
    await s3.send(
      new DeleteObjectCommand({ Bucket: s3Cfg.bucket, Key: fileKey })
    );
    return;
  }
  const root = getLocalStorageRoot();
  const targetPath = path.resolve(root, fileKey);
  if (!targetPath.startsWith(root)) return;
  await fs.unlink(targetPath).catch(() => undefined);
}

export async function getSignedFileUrl(
  fileKey: string,
  expiresInSeconds = 900,
  fileName?: string
): Promise<string> {
  const s3Cfg = await getActiveS3Config();
  if (s3Cfg?.bucket) {
    const s3 = buildS3Client(s3Cfg);
    const cmd = new GetObjectCommand({
      Bucket: s3Cfg.bucket,
      Key: fileKey,
      ResponseContentDisposition: fileName
        ? `inline; filename="${fileName.replace(/"/g, "")}"`
        : undefined,
    });
    return getS3PresignedUrl(s3, cmd, { expiresIn: expiresInSeconds });
  }

  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const payload = `${fileKey}|${exp}`;
  const sig = signHmac(payload);
  const qs = new URLSearchParams({
    key: fileKey,
    exp: String(exp),
    sig,
    ...(fileName ? { name: fileName } : {}),
  });
  return `/api/files/download?${qs.toString()}`;
}

export function verifySignedFileToken(
  fileKey: string,
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  return verifyHmac(`${fileKey}|${exp}`, sig);
}
