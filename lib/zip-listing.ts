// List the files inside a .zip without downloading it: read the zip's
// table of contents from the end of the file with HTTP range requests.

export type ZipEntry = { name: string; size: number; isFolder: boolean };

const EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CENTRAL_SIG = 0x02014b50;
const MAX_TAIL = 65_557; // end record (22) + longest comment (65 535)
const MAX_DIRECTORY = 8 * 1024 * 1024;

async function fetchRange(url: string, range: string): Promise<DataView> {
  const response = await fetch(url, { headers: { Range: range } });
  if (response.status !== 206 && response.status !== 200) throw new Error(`Range request failed (${response.status})`);
  return new DataView(await response.arrayBuffer());
}

function u64(view: DataView, offset: number) {
  return Number(view.getBigUint64(offset, true));
}

/** Parse a zip's central directory (exported for tests). */
export function parseCentralDirectory(view: DataView, limit: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  let at = 0;
  while (at + 46 <= view.byteLength && entries.length < limit) {
    if (view.getUint32(at, true) !== CENTRAL_SIG) break;
    let size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const name = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + at + 46, nameLength));
    if (size === 0xffffffff) {
      // Zip64: the real size is in the extra field (id 0x0001).
      let extra = at + 46 + nameLength;
      const end = extra + extraLength;
      while (extra + 4 <= end) {
        const id = view.getUint16(extra, true);
        const length = view.getUint16(extra + 2, true);
        if (id === 0x0001 && length >= 8) {
          size = u64(view, extra + 4);
          break;
        }
        extra += 4 + length;
      }
    }
    entries.push({ name, size, isFolder: name.endsWith("/") });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Find the end-of-central-directory record in the tail of a zip (exported for tests). */
export function findDirectory(tail: DataView, tailStart: number): { offset: number; size: number; zip64At: number | null } | null {
  for (let at = tail.byteLength - 22; at >= 0; at -= 1) {
    if (tail.getUint32(at, true) !== EOCD_SIG) continue;
    const size = tail.getUint32(at + 12, true);
    const offset = tail.getUint32(at + 16, true);
    let zip64At: number | null = null;
    if ((size === 0xffffffff || offset === 0xffffffff) && at >= 20 && tail.getUint32(at - 20, true) === ZIP64_LOCATOR_SIG) {
      zip64At = u64(tail, at - 20 + 8);
    }
    return { offset, size, zip64At: zip64At ?? null };
  }
  void tailStart;
  return null;
}

export async function listZipEntries(url: string, limit = 500): Promise<{ entries: ZipEntry[]; truncated: boolean }> {
  const tail = await fetchRange(url, `bytes=-${MAX_TAIL}`);
  const found = findDirectory(tail, 0);
  if (!found) throw new Error("Not a zip file");
  let { offset, size } = found;
  if (found.zip64At !== null) {
    const record = await fetchRange(url, `bytes=${found.zip64At}-${found.zip64At + 55}`);
    if (record.getUint32(0, true) !== ZIP64_EOCD_SIG) throw new Error("Bad zip64 record");
    size = u64(record, 40);
    offset = u64(record, 48);
  }
  const truncated = size > MAX_DIRECTORY;
  const directory = await fetchRange(url, `bytes=${offset}-${offset + Math.min(size, MAX_DIRECTORY) - 1}`);
  const entries = parseCentralDirectory(directory, limit);
  return { entries, truncated: truncated || entries.length >= limit };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
