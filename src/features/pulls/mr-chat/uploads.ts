import { useSyncExternalStore } from "react";
import type { AgentKind } from "@/lib/ai/agent";
import { encodeBase64 } from "@/lib/attachments/encode";

export const MAX_MR_CHAT_UPLOADS = 3;
export const MAX_MR_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_MR_CHAT_TEXT_BYTES = 8 * 1024;
export const MR_CHAT_UPLOAD_HELP =
  "Paste or choose up to 3 files. UTF-8 text: 8 KB per file. PNG, JPEG, or WebP: 4 MB per image and Codex only. If your clipboard only pastes a filename, use Attach local files.";

type MrChatImageMime = "image/png" | "image/jpeg" | "image/webp";
interface UploadBase {
  id: string;
  name: string;
  size: number;
}
export type MrChatUpload =
  | (UploadBase & {
      kind: "image";
      mime: MrChatImageMime;
      base64: string;
      pngThumbnailSafe: boolean;
    })
  | (UploadBase & { kind: "text"; text: string });

function imageMime(bytes: Uint8Array): MrChatImageMime | null {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v))
    return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (
    [82, 73, 70, 70].every((v, i) => bytes[i] === v) &&
    [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v)
  )
    return "image/webp";
  return null;
}

function safePngThumbnail(header: Uint8Array): boolean {
  if (
    header.byteLength < 24 ||
    ![73, 72, 68, 82].every((v, i) => header[i + 12] === v)
  )
    return false;
  const view = new DataView(
    header.buffer,
    header.byteOffset,
    header.byteLength,
  );
  const w = view.getUint32(16);
  const h = view.getUint32(20);
  return w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 8_000_000;
}

const TEXT_EXT =
  /\.(?:txt|text|md|markdown|csv|tsv|json|jsonl|xml|ya?ml|toml|ini|log|diff|patch|html|css|js|ts|jsx|tsx|py|rs|go|java|sh|sql|c|h|cpp)$/i;

/** Read only explicit browser File objects, never paths derived from pasted text. */
export async function readMrChatUpload(
  file: File,
  agent: AgentKind,
): Promise<MrChatUpload> {
  const name =
    Array.from(file.name.slice(0, 200), (ch) => {
      const n = ch.charCodeAt(0);
      return n < 32 || n === 127 ? "_" : ch;
    }).join("") || "Clipboard file";
  if (!file.size || file.size > MAX_MR_CHAT_IMAGE_BYTES)
    throw new Error(`${name}: empty or exceeds the 4 MB attachment limit.`);
  const prefix = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The attachment couldn't be read."));
    };
    reader.onerror = () =>
      reject(new Error("The attachment couldn't be read."));
    reader.readAsArrayBuffer(file.slice(0, 24));
  });
  const header = new Uint8Array(prefix);
  const mime = imageMime(header);
  const base = { id: crypto.randomUUID(), name, size: file.size };
  if (mime) {
    if (agent !== "codex")
      throw new Error(`${name}: image attachments require Codex.`);
    return {
      ...base,
      kind: "image",
      mime,
      base64: await encodeBase64(file),
      pngThumbnailSafe: mime === "image/png" && safePngThumbnail(header),
    };
  }
  if (
    !file.type.startsWith("text/") &&
    file.type !== "application/json" &&
    !TEXT_EXT.test(name)
  )
    throw new Error(
      `${name}: only PNG, JPEG, WebP, and UTF-8 text files are supported.`,
    );
  if (file.size > MAX_MR_CHAT_TEXT_BYTES)
    throw new Error(`${name}: UTF-8 text files must be 8 KB or less.`);
  const b64 = await encodeBase64(file);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(b64), (char) => char.charCodeAt(0)),
    );
    for (const ch of text) {
      const n = ch.charCodeAt(0);
      if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127)
        throw new Error("Unexpected control bytes");
    }
  } catch {
    throw new Error(`${name}: not a valid UTF-8 text file.`);
  }
  return { ...base, kind: "text", text };
}

export function mrChatClipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files ?? []);
  if (files.length) return files;
  return Array.from(data.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

const EMPTY_UPLOADS: readonly MrChatUpload[] = [];
const draftUploads: Map<string, readonly MrChatUpload[]> = new Map();
const listeners = new Set<() => void>();
export const MAX_PENDING_MR_CHAT_BYTES = 24 * 1024 * 1024;

export function mrChatUploadBytes(uploads: readonly MrChatUpload[] = []) {
  return uploads.reduce((sum, file) => sum + file.size, 0);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getMrChatUploads(key: string): readonly MrChatUpload[] {
  return draftUploads.get(key) ?? EMPTY_UPLOADS;
}

/** Only lives in the process (like editor drafts), never writes clipboard bytes to disk. */
export function setMrChatUploads(
  key: string,
  uploads: readonly MrChatUpload[],
) {
  const files = [...draftUploads]
    .filter(([draft]) => draft !== key)
    .flatMap(([, files]) => files)
    .concat(uploads);
  const size = mrChatUploadBytes(files);
  if (uploads.length > MAX_MR_CHAT_UPLOADS || size > MAX_PENDING_MR_CHAT_BYTES)
    return false;
  if (uploads.length) draftUploads.set(key, uploads);
  else draftUploads.delete(key);
  for (const listener of listeners) listener();
  return true;
}

export function useMrChatUploads(key: string) {
  return useSyncExternalStore(subscribe, () => getMrChatUploads(key));
}

export function exportMrChatUploads(id: string) {
  return [...draftUploads].filter(([key]) => key.startsWith(`${id}|chat|`));
}

export function importMrChatUploads(
  id: string,
  uploads: Array<[string, readonly MrChatUpload[]]>,
) {
  for (const key of [...draftUploads.keys()]) {
    if (key.startsWith(`${id}|chat|`)) draftUploads.delete(key);
  }
  for (const [key, files] of uploads) {
    if (key.startsWith(`${id}|chat|`)) draftUploads.set(key, files);
  }
  for (const listener of listeners) listener();
}
