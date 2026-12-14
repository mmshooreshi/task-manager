import { compressImageBlobToDataUrl } from './linkImportHelper';

export interface SlicerFileMeta {
  title?: string;
  image_url?: string;
  est_duration_min?: number;
  est_filament_g?: number;
  material?: string;
  color_hex?: string;
  notes?: string;
}

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

/** Parses ZIP End-of-Central-Directory so files with bit-3 data descriptors still report exact sizes. */
function listZipEntries(buf: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buf);
  const len = view.byteLength;
  const minEocd = Math.max(0, len - 65557);
  let eocdOffset = -1;
  for (let i = len - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let offset = view.getUint32(eocdOffset + 16, true);
  const dec = new TextDecoder();
  const entries: ZipEntry[] = [];

  for (let i = 0; i < totalEntries && offset + 46 <= len; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const uncompSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = dec.decode(new Uint8Array(buf, offset + 46, nameLen));
    entries.push({ name, method, compSize, uncompSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntryBytes(buf: ArrayBuffer, entry: ZipEntry): Promise<Uint8Array | null> {
  const view = new DataView(buf);
  if (entry.localOffset + 30 > view.byteLength) return null;
  if (view.getUint32(entry.localOffset, true) !== 0x04034b50) return null;
  const nameLen = view.getUint16(entry.localOffset + 26, true);
  const extraLen = view.getUint16(entry.localOffset + 28, true);
  const dataStart = entry.localOffset + 30 + nameLen + extraLen;
  if (dataStart + entry.compSize > view.byteLength) return null;

  const compressed = new Uint8Array(buf, dataStart, entry.compSize);
  if (entry.method === 0) return compressed;
  if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  return null;
}

function parseSliceDurationSeconds(raw?: string | number | null): number | undefined {
  if (raw == null) return undefined;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return Math.max(1, Math.round(n / 60));
  return undefined;
}

export async function extractSlicerFileMeta(file: File): Promise<SlicerFileMeta | null> {
  const lower = file.name.toLowerCase();
  const baseTitle = file.name
    .replace(/\.gcode\.3mf$/i, '')
    .replace(/\.(3mf|gcode|gco)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  if (lower.endsWith('.3mf')) {
    const buf = await file.arrayBuffer();
    const entries = listZipEntries(buf);
    if (!entries.length) return baseTitle ? { title: baseTitle } : null;

    const out: SlicerFileMeta = { title: baseTitle || undefined };
    const findEntry = (patterns: RegExp[]) =>
      patterns.map((re) => entries.find((e) => re.test(e.name))).find(Boolean);

    // 1) Embedded cover / plate preview PNG
    const imgEntry = findEntry([
      /^Metadata\/plate_1\.png$/i,
      /^Metadata\/plate_\d+\.png$/i,
      /^Metadata\/top_1\.png$/i,
      /^Metadata\/thumbnail.*\.png$/i,
      /\.png$/i,
    ]);
    if (imgEntry) {
      const bytes = await readZipEntryBytes(buf, imgEntry);
      if (bytes && bytes.byteLength > 200) {
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' });
        out.image_url = await compressImageBlobToDataUrl(blob, 700);
      }
    }

    // 2) Metadata/slice_info.config (Bambu Studio / OrcaSlicer / PrusaSlicer)
    const sliceEntry = findEntry([/^Metadata\/slice_info\.config$/i, /slice_info\.config$/i]);
    if (sliceEntry) {
      const bytes = await readZipEntryBytes(buf, sliceEntry);
      if (bytes) {
        const xml = new TextDecoder().decode(bytes);
        const pred = xml.match(/key=["']prediction["']\s+value=["'](\d+(?:\.\d+)?)["']/i);
        if (pred) out.est_duration_min = parseSliceDurationSeconds(pred[1]);

        const wt = xml.match(/key=["']weight["']\s+value=["'](\d+(?:\.\d+)?)["']/i);
        if (wt) out.est_filament_g = Math.round(Number(wt[1]) * 10) / 10;

        // Sum filament used_g across multi-color filaments if main weight wasn't populated
        const usedMatches = Array.from(xml.matchAll(/<filament[^>]*used_g=["'](\d+(?:\.\d+)?)["'][^>]*>/gi));
        if (!out.est_filament_g && usedMatches.length > 0) {
          const sum = usedMatches.reduce((acc, m) => acc + Number(m[1] || 0), 0);
          if (sum > 0) out.est_filament_g = Math.round(sum * 10) / 10;
        }

        const matMatch = xml.match(/<filament[^>]*\btype=["']([^"']+)["']/i);
        if (matMatch) out.material = matMatch[1];

        const colMatch = xml.match(/<filament[^>]*\bcolor=["'](#[0-9a-fA-F]{6})["']/i);
        if (colMatch) out.color_hex = colMatch[1];

        const lhMatch = xml.match(/key=["']layer_height["']\s+value=["']([^"']+)["']/i);
        if (lhMatch) out.notes = `${lhMatch[1]}mm layer height`;
      }
    }

    // 3) Metadata/plate_1.json fallback
    const plateJson = findEntry([/^Metadata\/plate_1\.json$/i]);
    if (plateJson && (!out.est_duration_min || !out.est_filament_g)) {
      const bytes = await readZipEntryBytes(buf, plateJson);
      if (bytes) {
        try {
          const data = JSON.parse(new TextDecoder().decode(bytes));
          if (!out.est_duration_min && data.prediction) {
            out.est_duration_min = parseSliceDurationSeconds(data.prediction);
          }
          if (!out.est_filament_g && data.weight) {
            out.est_filament_g = Math.round(Number(data.weight) * 10) / 10;
          }
        } catch {}
      }
    }

    return out;
  }

  if (lower.endsWith('.gcode') || lower.endsWith('.gco')) {
    const size = file.size;
    const headTxt = await file.slice(0, Math.min(size, 18_000)).text();
    const tailTxt = size > 18_000 ? await file.slice(Math.max(0, size - 18_000)).text() : '';
    const txt = `${headTxt}\n${tailTxt}`;
    const out: SlicerFileMeta = { title: baseTitle || undefined };

    const timeLine = txt.match(/estimated printing time[^=:\n]*[=:]\s*([^\n;]+)/i);
    if (timeLine) {
      const s = timeLine[1];
      const d = Number(s.match(/(\d+)\s*d/i)?.[1] || 0);
      const h = Number(s.match(/(\d+)\s*h/i)?.[1] || 0);
      const m = Number(s.match(/(\d+)\s*m/i)?.[1] || 0);
      const mins = d * 1440 + h * 60 + m;
      if (mins > 0) out.est_duration_min = mins;
    }

    const wtLine = txt.match(/(?:total\s+)?filament\s+(?:weight|used)\s*\[g\]\s*[=:]\s*([0-9., ]+)/i);
    if (wtLine) {
      const sum = wtLine[1]
        .split(',')
        .map((x) => parseFloat(x.trim()))
        .filter((n) => Number.isFinite(n))
        .reduce((a, b) => a + b, 0);
      if (sum > 0) out.est_filament_g = Math.round(sum * 10) / 10;
    }

    const matLine = txt.match(/filament_type\s*=\s*([A-Z0-9+-]+)/i);
    if (matLine) out.material = matLine[1].trim();

    return out;
  }

  return null;
}

export function isSlicerFile(file: File): boolean {
  const n = file.name.toLowerCase();
  return n.endsWith('.3mf') || n.endsWith('.gcode') || n.endsWith('.gco');
}
