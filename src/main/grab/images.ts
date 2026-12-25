import { app } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export function imageExt(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return ".jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return ".webp";
  return "";
}

export async function newGrabDir() {
  const dir = path.join(app.getPath("userData"), "grab", new Date().toISOString().slice(0, 10), randomUUID().slice(0, 8));
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function saveDataImage(bytes: Buffer, dir: string, index: number) {
  const ext = imageExt(bytes);
  if (!ext) return undefined;
  const file = path.join(dir, String(index).padStart(2, "0") + ext);
  await fs.writeFile(file, bytes);
  return file;
}
