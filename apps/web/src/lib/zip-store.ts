/**
 * Zero-dependency, 100% client-safe PKZIP STORE writer and hardened PKZIP
 * STORE/DEFLATE reader for Decree 93 audit dossiers (DOS/Give#706).
 *
 * Security & correctness invariants:
 * - Zero server, database, Supabase, Node built-in, or third-party imports.
 * - Deterministic STORE output: entries are sorted by code-unit order and
 *   stamped with a deterministic UTC DOS timestamp derived from `modifiedAtIso`
 *   (defaulting to `2026-01-01T00:00:00.000Z`) and UTF-8 flag bit 11 (`0x0800`).
 * - Hardened reader caps: max archive 50 MB, max entry 50 MB, max cumulative
 *   uncompressed 100 MB, max 100 entries. DEFLATE (`method 8`) streams through
 *   `DecompressionStream("deflate-raw")` and counts bytes per chunk so ZIP bombs
 *   abort immediately before full allocation.
 * - Rejects encrypted entries (GP bit 0 / 6 / 13), ZIP64, multi-disk archives,
 *   unsupported compression methods, path traversal (`..`), leading `/` or `\`,
 *   Windows drive letters, control/NUL characters, and duplicate normalized paths.
 * - Cleanly filters OS junk (`__MACOSX/*`, `.DS_Store`, `Thumbs.db`, directory
 *   entries ending with `/`) and unwraps a single common top-level directory.
 */

export const ZIP_MAX_ARCHIVE_BYTES = 50 * 1024 * 1024
export const ZIP_MAX_ENTRY_BYTES = 50 * 1024 * 1024
export const ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
export const ZIP_MAX_ENTRIES = 100
export const ZIP_DEFAULT_MODIFIED_AT_ISO = "2026-01-01T00:00:00.000Z"

const SIG_LOCAL_FILE_HEADER = 0x04034b50
const SIG_CENTRAL_DIR_HEADER = 0x02014b50
const SIG_EOCD = 0x06054b50
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50

const FLAG_ENCRYPTED = 0x0001
const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_STRONG_ENCRYPTED = 0x0040
const FLAG_UTF8 = 0x0800
const FLAG_MASKED_CD = 0x2000

const METHOD_STORE = 0
const METHOD_DEFLATE = 8

const ZIP_VERSION_20 = 20
const EOCD_MIN_BYTES = 22
const EOCD_MAX_SEARCH_BYTES = 22 + 0xffff
const LFH_FIXED_BYTES = 30
const CDFH_FIXED_BYTES = 46
const DEFLATE_FEED_CHUNK_BYTES = 16 * 1024
const EXTRA_ZIP64_HEADER_ID = 0x0001
const PKZIP_MAX_CLASSIC_ENTRIES = 0xfffe
const PKZIP_MAX_CLASSIC_BYTES = 0xfffffffe
const VERSION_MADE_BY_UNIX = 3
const UNIX_FILE_TYPE_MASK = 0xf000
const UNIX_FILE_TYPE_SYMLINK = 0xa000

const DEFLATE_UNAVAILABLE_MESSAGE =
  "Trình duyệt không hỗ trợ DecompressionStream để giải nén tệp ZIP nén DEFLATE. Vui lòng cập nhật trình duyệt hoặc giải nén thư mục rồi chọn trực tiếp các tệp."

const DRIVE_LETTER_RE = /^[A-Za-z]:/

const UTF8_ENCODER = new TextEncoder()
const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true })

export type ZipErrorCode =
  | "archive_too_large"
  | "invalid_archive"
  | "zip64_unsupported"
  | "multidisk_unsupported"
  | "too_many_entries"
  | "encrypted_entry"
  | "unsupported_compression"
  | "deflate_unavailable"
  | "invalid_path"
  | "duplicate_entry"
  | "entry_too_large"
  | "total_too_large"
  | "crc_mismatch"
  | "size_mismatch"
  | "decompress_failed"

export class ZipStoreError extends Error {
  readonly code: ZipErrorCode

  constructor(code: ZipErrorCode, message: string) {
    super(message)
    this.name = "ZipStoreError"
    this.code = code
  }
}

export interface ZipWriteEntry {
  /** Forward-slash relative path inside the archive (e.g. `"MANIFEST.txt"`). */
  name: string
  /** UTF-8 string or binary bytes to store without compression. */
  content: string | Uint8Array
}

export interface ZipWriteOptions {
  /** ISO-8601 timestamp for deterministic DOS date/time headers. */
  modifiedAtIso?: string
  maxArchiveBytes?: number
  maxEntries?: number
  maxEntryBytes?: number
  maxTotalUncompressedBytes?: number
}

export interface ZipReadEntry {
  name: string
  bytes: Uint8Array<ArrayBuffer>
  compressionMethod: 0 | 8
  crc32: number
}

export type ZipReadResult =
  | {
      ok: true
      entries: readonly ZipReadEntry[]
      unwrappedRootDir: string | null
      ignoredJunkCount: number
    }
  | {
      ok: false
      code: ZipErrorCode
      message: string
    }

export interface ZipReadOptions {
  maxArchiveBytes?: number
  maxEntries?: number
  maxEntryBytes?: number
  maxTotalUncompressedBytes?: number
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

/**
 * Computes the standard IEEE 802.3 unsigned 32-bit CRC-32 checksum.
 */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.byteLength; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function resolveCap(value: number | undefined, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value)
  }
  return fallback
}

function encodeDosDateTime(iso?: string): { dosTime: number; dosDate: number } {
  const parsedMs = typeof iso === "string" ? Date.parse(iso) : Number.NaN
  const effectiveMs = Number.isFinite(parsedMs) ? parsedMs : Date.parse(ZIP_DEFAULT_MODIFIED_AT_ISO)
  const date = new Date(effectiveMs)

  let year = date.getUTCFullYear()
  let month = date.getUTCMonth() + 1
  let day = date.getUTCDate()
  let hours = date.getUTCHours()
  let minutes = date.getUTCMinutes()
  let seconds = date.getUTCSeconds()

  if (year < 1980) {
    year = 1980
    month = 1
    day = 1
    hours = 0
    minutes = 0
    seconds = 0
  } else if (year > 2107) {
    year = 2107
    month = 12
    day = 31
    hours = 23
    minutes = 59
    seconds = 58
  }

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (Math.floor(seconds / 2) & 0x1f)
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f)
  return { dosTime, dosDate }
}

function validateSafeWritePath(name: string): string | null {
  if (typeof name !== "string" || name.length === 0) {
    return "Tên tệp trong ZIP không được để trống."
  }
  if (hasControlChar(name)) {
    return "Tên tệp chứa ký tự điều khiển hoặc ký tự NUL không hợp lệ."
  }
  if (name.includes("\\")) {
    return "Tên tệp trong ZIP không được chứa dấu gạch chéo ngược."
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    return "Tên tệp trong ZIP không được bắt đầu hoặc kết thúc bằng dấu '/'."
  }
  if (DRIVE_LETTER_RE.test(name)) {
    return "Tên tệp trong ZIP không được chứa ký tự ổ đĩa."
  }
  const segments = name.split("/")
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      return "Tên tệp chứa đường dẫn không an toàn ('.', '..' hoặc đoạn rỗng)."
    }
  }
  return null
}

function inspectRawReadPath(rawName: string): { safe: boolean; normalized: string; isDirectory: boolean } {
  if (typeof rawName !== "string" || rawName.length === 0) {
    return { safe: false, normalized: "", isDirectory: false }
  }
  if (hasControlChar(rawName)) {
    return { safe: false, normalized: "", isDirectory: false }
  }
  if (rawName.startsWith("/") || rawName.startsWith("\\")) {
    return { safe: false, normalized: "", isDirectory: false }
  }
  if (DRIVE_LETTER_RE.test(rawName)) {
    return { safe: false, normalized: "", isDirectory: false }
  }

  const normalized = rawName.replaceAll("\\", "/")
  const isDirectory = normalized.endsWith("/")
  const trimmed = isDirectory ? normalized.slice(0, -1) : normalized
  if (trimmed.length > 0) {
    const rawSegments = trimmed.split("/")
    for (const seg of rawSegments) {
      if (seg === "..") {
        return { safe: false, normalized: "", isDirectory: false }
      }
    }
  }

  return { safe: true, normalized, isDirectory }
}

function isOsJunkPath(normalized: string, isDirectory: boolean): boolean {
  if (isDirectory) return true
  const segments = normalized.split("/")
  if (segments[0] === "__MACOSX") return true
  const basename = segments[segments.length - 1]
  if (basename === ".DS_Store") return true
  if (basename.toLowerCase() === "thumbs.db") return true
  return false
}

function hasStrictNormalizedSegments(normalized: string): boolean {
  if (normalized.length === 0 || normalized.startsWith("/") || normalized.endsWith("/")) return false
  const segments = normalized.split("/")
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return false
  }
  return true
}

function hasZip64ExtraField(bytes: Uint8Array, extraStart: number, extraLen: number): boolean {
  const extraEnd = extraStart + extraLen
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = extraStart
  while (pos + 4 <= extraEnd) {
    const headerId = view.getUint16(pos, true)
    const dataSize = view.getUint16(pos + 2, true)
    if (headerId === EXTRA_ZIP64_HEADER_ID) return true
    pos += 4 + dataSize
  }
  return false
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function toExactUint8Array(content: string | Uint8Array): Uint8Array<ArrayBuffer> {
  if (typeof content === "string") {
    const encoded = UTF8_ENCODER.encode(content)
    const copy = new Uint8Array(encoded.byteLength)
    copy.set(encoded)
    return copy
  }
  const copy = new Uint8Array(content.byteLength)
  copy.set(content)
  return copy
}

/**
 * Builds a deterministic PKZIP archive using compression method `0` (`STORE`).
 *
 * Entries are validated for path safety and uniqueness, then sorted
 * deterministically by UTF-16/ASCII code-unit order so identical inputs always
 * produce byte-for-byte identical `.zip` archives.
 */
export function buildZipStore(entries: readonly ZipWriteEntry[], options?: ZipWriteOptions): Uint8Array<ArrayBuffer> {
  const rawMaxArchiveBytes = resolveCap(options?.maxArchiveBytes, ZIP_MAX_ARCHIVE_BYTES)
  const maxArchiveBytes = Math.min(rawMaxArchiveBytes, PKZIP_MAX_CLASSIC_BYTES)
  const rawMaxEntries = resolveCap(options?.maxEntries, ZIP_MAX_ENTRIES)
  const maxEntries = Math.min(rawMaxEntries, PKZIP_MAX_CLASSIC_ENTRIES)
  const rawMaxEntryBytes = resolveCap(options?.maxEntryBytes, ZIP_MAX_ENTRY_BYTES)
  const maxEntryBytes = Math.min(rawMaxEntryBytes, PKZIP_MAX_CLASSIC_BYTES)
  const maxTotalUncompressedBytes = resolveCap(options?.maxTotalUncompressedBytes, ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES)

  if (entries.length > maxEntries) {
    throw new ZipStoreError("too_many_entries", `Số lượng tệp vượt quá giới hạn cho phép (${maxEntries} tệp).`)
  }

  const { dosTime, dosDate } = encodeDosDateTime(options?.modifiedAtIso)
  const seenNames = new Set<string>()
  const prepared: {
    name: string
    nameBytes: Uint8Array<ArrayBuffer>
    data: Uint8Array<ArrayBuffer>
    checksum: number
  }[] = []

  let totalUncompressed = 0

  for (const entry of entries) {
    const pathError = validateSafeWritePath(entry.name)
    if (pathError !== null) {
      throw new ZipStoreError("invalid_path", pathError)
    }
    if (seenNames.has(entry.name)) {
      throw new ZipStoreError("duplicate_entry", `Tên tệp bị trùng lặp trong tệp ZIP: ${entry.name}`)
    }
    seenNames.add(entry.name)

    const nameBytes = toExactUint8Array(entry.name)
    if (nameBytes.byteLength === 0 || nameBytes.byteLength > 0xffff) {
      throw new ZipStoreError("invalid_path", "Độ dài tên tệp trong ZIP vượt quá giới hạn 65.535 byte.")
    }

    const data = toExactUint8Array(entry.content)
    if (data.byteLength > maxEntryBytes) {
      throw new ZipStoreError("entry_too_large", `Tệp "${entry.name}" vượt quá giới hạn dung lượng cho phép.`)
    }
    totalUncompressed += data.byteLength
    if (totalUncompressed > maxTotalUncompressedBytes) {
      throw new ZipStoreError("total_too_large", "Tổng dung lượng giải nén vượt quá giới hạn cho phép.")
    }

    prepared.push({
      name: entry.name,
      nameBytes,
      data,
      checksum: crc32(data),
    })
  }

  prepared.sort((a, b) => compareCodeUnits(a.name, b.name))

  let localSectionBytes = 0
  let centralDirBytes = 0
  for (const item of prepared) {
    localSectionBytes += LFH_FIXED_BYTES + item.nameBytes.byteLength + item.data.byteLength
    centralDirBytes += CDFH_FIXED_BYTES + item.nameBytes.byteLength
  }

  const totalArchiveBytes = localSectionBytes + centralDirBytes + EOCD_MIN_BYTES
  if (totalArchiveBytes > maxArchiveBytes) {
    throw new ZipStoreError("archive_too_large", "Dung lượng tệp ZIP đầu ra vượt quá giới hạn cho phép.")
  }

  const out = new Uint8Array(totalArchiveBytes)
  const view = new DataView(out.buffer)
  const localOffsets: number[] = []
  let offset = 0

  for (const item of prepared) {
    localOffsets.push(offset)
    view.setUint32(offset, SIG_LOCAL_FILE_HEADER, true)
    view.setUint16(offset + 4, ZIP_VERSION_20, true)
    view.setUint16(offset + 6, FLAG_UTF8, true)
    view.setUint16(offset + 8, METHOD_STORE, true)
    view.setUint16(offset + 10, dosTime, true)
    view.setUint16(offset + 12, dosDate, true)
    view.setUint32(offset + 14, item.checksum, true)
    view.setUint32(offset + 18, item.data.byteLength, true)
    view.setUint32(offset + 22, item.data.byteLength, true)
    view.setUint16(offset + 26, item.nameBytes.byteLength, true)
    view.setUint16(offset + 28, 0, true)
    offset += LFH_FIXED_BYTES

    out.set(item.nameBytes, offset)
    offset += item.nameBytes.byteLength

    out.set(item.data, offset)
    offset += item.data.byteLength
  }

  const centralDirOffset = offset

  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i]
    view.setUint32(offset, SIG_CENTRAL_DIR_HEADER, true)
    view.setUint16(offset + 4, ZIP_VERSION_20, true)
    view.setUint16(offset + 6, ZIP_VERSION_20, true)
    view.setUint16(offset + 8, FLAG_UTF8, true)
    view.setUint16(offset + 10, METHOD_STORE, true)
    view.setUint16(offset + 12, dosTime, true)
    view.setUint16(offset + 14, dosDate, true)
    view.setUint32(offset + 16, item.checksum, true)
    view.setUint32(offset + 20, item.data.byteLength, true)
    view.setUint32(offset + 24, item.data.byteLength, true)
    view.setUint16(offset + 28, item.nameBytes.byteLength, true)
    view.setUint16(offset + 30, 0, true)
    view.setUint16(offset + 32, 0, true)
    view.setUint16(offset + 34, 0, true)
    view.setUint16(offset + 36, 0, true)
    view.setUint32(offset + 38, 0, true)
    view.setUint32(offset + 42, localOffsets[i], true)
    offset += CDFH_FIXED_BYTES

    out.set(item.nameBytes, offset)
    offset += item.nameBytes.byteLength
  }

  view.setUint32(offset, SIG_EOCD, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralDirBytes, true)
  view.setUint32(offset + 16, centralDirOffset, true)
  view.setUint16(offset + 20, 0, true)

  return out
}

function locateEocd(bytes: Uint8Array, view: DataView): number {
  const minPos = Math.max(0, bytes.byteLength - EOCD_MAX_SEARCH_BYTES)
  for (let pos = bytes.byteLength - EOCD_MIN_BYTES; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) !== SIG_EOCD) continue
    const commentLen = view.getUint16(pos + 20, true)
    if (pos + EOCD_MIN_BYTES + commentLen === bytes.byteLength) {
      return pos
    }
  }
  return -1
}

type InflateDeflateErrorCode = "entry_too_large" | "total_too_large" | "decompress_failed" | "deflate_unavailable"

interface InflateDeflateOk {
  ok: true
  bytes: Uint8Array<ArrayBuffer>
}

interface InflateDeflateErr {
  ok: false
  code: InflateDeflateErrorCode
}

type InflateDeflateResult = InflateDeflateOk | InflateDeflateErr

async function inflateDeflateRawBounded(
  compressed: Uint8Array,
  maxEntryBytes: number,
  remainingTotalBytes: number
): Promise<InflateDeflateResult> {
  let ds: DecompressionStream
  try {
    ds = new DecompressionStream("deflate-raw")
  } catch {
    return { ok: false, code: "deflate_unavailable" }
  }
  const writer = ds.writable.getWriter()
  const reader = ds.readable.getReader()

  let abortedCode: "entry_too_large" | "total_too_large" | null = null
  let writeFailed = false

  const feedPromise = (async () => {
    try {
      for (let pos = 0; pos < compressed.byteLength; pos += DEFLATE_FEED_CHUNK_BYTES) {
        if (abortedCode !== null) break
        const end = Math.min(pos + DEFLATE_FEED_CHUNK_BYTES, compressed.byteLength)
        const chunk = new Uint8Array(end - pos)
        chunk.set(compressed.subarray(pos, end))
        await writer.write(chunk)
      }
      if (abortedCode === null) {
        await writer.close()
      }
    } catch {
      writeFailed = true
    }
  })()

  const chunks: Uint8Array[] = []
  let inflatedBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue

      const nextTotal = inflatedBytes + value.byteLength
      if (nextTotal > maxEntryBytes) {
        abortedCode = "entry_too_large"
        await Promise.allSettled([reader.cancel(), writer.abort()])
        await feedPromise
        return { ok: false, code: "entry_too_large" }
      }
      if (nextTotal > remainingTotalBytes) {
        abortedCode = "total_too_large"
        await Promise.allSettled([reader.cancel(), writer.abort()])
        await feedPromise
        return { ok: false, code: "total_too_large" }
      }

      chunks.push(value)
      inflatedBytes = nextTotal
    }
  } catch {
    await Promise.allSettled([reader.cancel(), writer.abort()])
    await feedPromise
    if (abortedCode !== null) {
      return { ok: false, code: abortedCode }
    }
    return { ok: false, code: "decompress_failed" }
  }

  await feedPromise
  if (abortedCode !== null) {
    return { ok: false, code: abortedCode }
  }
  if (writeFailed) {
    return { ok: false, code: "decompress_failed" }
  }

  const output = new Uint8Array(inflatedBytes)
  let outOffset = 0
  for (const chunk of chunks) {
    output.set(chunk, outOffset)
    outOffset += chunk.byteLength
  }
  return { ok: true, bytes: output }
}

interface ParsedCdEntry {
  name: string
  compressionMethod: 0 | 8
  expectedCrc32: number
  compressedSize: number
  uncompressedSize: number
  dataStart: number
  dataEnd: number
}

function failRead(code: ZipErrorCode, message: string): ZipReadResult {
  return { ok: false, code, message }
}

/**
 * Reads and verifies a PKZIP archive (`STORE` method 0 and `DEFLATE` method 8)
 * with strict ZIP-bomb, path-traversal, encryption, ZIP64, and CRC-32 guards.
 */
export async function readZipArchive(bytes: Uint8Array, options?: ZipReadOptions): Promise<ZipReadResult> {
  const maxArchiveBytes = resolveCap(options?.maxArchiveBytes, ZIP_MAX_ARCHIVE_BYTES)
  const maxEntries = resolveCap(options?.maxEntries, ZIP_MAX_ENTRIES)
  const maxEntryBytes = resolveCap(options?.maxEntryBytes, ZIP_MAX_ENTRY_BYTES)
  const maxTotalUncompressedBytes = resolveCap(options?.maxTotalUncompressedBytes, ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES)

  if (bytes.byteLength > maxArchiveBytes) {
    return failRead(
      "archive_too_large",
      `Tệp ZIP vượt quá dung lượng tối đa cho phép (${Math.round(maxArchiveBytes / (1024 * 1024))} MB).`
    )
  }

  if (bytes.byteLength < EOCD_MIN_BYTES) {
    return failRead("invalid_archive", "Tệp ZIP không hợp lệ hoặc bị cắt cụt.")
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocdPos = locateEocd(bytes, view)
  if (eocdPos < 0) {
    return failRead("invalid_archive", "Không tìm thấy phần kết thúc danh mục hợp lệ (EOCD) trong tệp ZIP.")
  }

  const diskNumber = view.getUint16(eocdPos + 4, true)
  const cdStartDisk = view.getUint16(eocdPos + 6, true)
  const diskEntries = view.getUint16(eocdPos + 8, true)
  const totalEntries = view.getUint16(eocdPos + 10, true)
  const cdSize = view.getUint32(eocdPos + 12, true)
  const cdOffset = view.getUint32(eocdPos + 16, true)

  const hasZip64Locator = eocdPos >= 20 && view.getUint32(eocdPos - 20, true) === SIG_ZIP64_EOCD_LOCATOR
  if (
    hasZip64Locator ||
    diskNumber === 0xffff ||
    cdStartDisk === 0xffff ||
    diskEntries === 0xffff ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    return failRead("zip64_unsupported", "Tệp ZIP định dạng ZIP64 chưa được hỗ trợ để đảm bảo an toàn trình duyệt.")
  }

  if (diskNumber !== 0 || cdStartDisk !== 0 || diskEntries !== totalEntries) {
    return failRead("multidisk_unsupported", "Không hỗ trợ tệp ZIP chia nhiều phần (multi-disk).")
  }

  if (totalEntries > maxEntries) {
    return failRead("too_many_entries", `Tệp ZIP chứa quá nhiều mục (${totalEntries}, tối đa ${maxEntries} mục).`)
  }

  const cdEnd = cdOffset + cdSize
  if (cdEnd > eocdPos) {
    return failRead("invalid_archive", "Vùng danh mục trung tâm của tệp ZIP không hợp lệ.")
  }

  const parsedEntries: ParsedCdEntry[] = []
  const seenNormalizedPaths = new Set<string>()
  let ignoredJunkCount = 0
  let pos = cdOffset

  for (let i = 0; i < totalEntries; i++) {
    if (pos + CDFH_FIXED_BYTES > cdEnd) {
      return failRead("invalid_archive", "Danh mục tệp ZIP bị cắt cụt.")
    }
    if (view.getUint32(pos, true) !== SIG_CENTRAL_DIR_HEADER) {
      return failRead("invalid_archive", "Chữ ký danh mục tệp ZIP không hợp lệ.")
    }

    const versionMadeBy = view.getUint16(pos + 4, true)
    const flags = view.getUint16(pos + 8, true)
    const compressionMethod = view.getUint16(pos + 10, true)
    const expectedCrc32 = view.getUint32(pos + 16, true)
    const compressedSize = view.getUint32(pos + 20, true)
    const uncompressedSize = view.getUint32(pos + 24, true)
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    const diskStart = view.getUint16(pos + 34, true)
    const externalAttrs = view.getUint32(pos + 38, true)
    const localHeaderOffset = view.getUint32(pos + 42, true)

    const nextPos = pos + CDFH_FIXED_BYTES + nameLen + extraLen + commentLen
    if (nextPos > cdEnd) {
      return failRead("invalid_archive", "Thông tin mục tệp trong danh mục ZIP vượt quá ranh giới hợp lệ.")
    }

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      diskStart === 0xffff ||
      hasZip64ExtraField(bytes, pos + CDFH_FIXED_BYTES + nameLen, extraLen)
    ) {
      return failRead("zip64_unsupported", "Tệp ZIP chứa trường mở rộng ZIP64 không được hỗ trợ.")
    }

    if (diskStart !== 0) {
      return failRead("multidisk_unsupported", "Không hỗ trợ tệp ZIP chia nhiều phần (multi-disk).")
    }

    const cdNameBytes = bytes.subarray(pos + CDFH_FIXED_BYTES, pos + CDFH_FIXED_BYTES + nameLen)
    let rawName: string
    try {
      rawName = UTF8_FATAL_DECODER.decode(cdNameBytes)
    } catch {
      return failRead("invalid_path", "Tên tệp trong ZIP không phải chuỗi UTF-8 hợp lệ.")
    }

    const hostOs = versionMadeBy >>> 8
    const unixMode = externalAttrs >>> 16
    if (hostOs === VERSION_MADE_BY_UNIX && (unixMode & UNIX_FILE_TYPE_MASK) === UNIX_FILE_TYPE_SYMLINK) {
      return failRead("invalid_path", `Không hỗ trợ liên kết tượng trưng (symlink) trong tệp ZIP: ${rawName}`)
    }

    const inspected = inspectRawReadPath(rawName)
    if (!inspected.safe) {
      return failRead(
        "invalid_path",
        "Phát hiện đường dẫn không an toàn trong tệp ZIP (ví dụ '..', ký tự điều khiển, ổ đĩa hoặc '/' ở đầu)."
      )
    }

    if (isOsJunkPath(inspected.normalized, inspected.isDirectory)) {
      ignoredJunkCount += 1
      pos = nextPos
      continue
    }

    if (!hasStrictNormalizedSegments(inspected.normalized)) {
      return failRead("invalid_path", `Đường dẫn tệp không hợp lệ trong ZIP: ${inspected.normalized}`)
    }

    if ((flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED | FLAG_MASKED_CD)) !== 0) {
      return failRead("encrypted_entry", `Tệp "${inspected.normalized}" có mật khẩu hoặc mã hóa, không thể xác minh.`)
    }

    if (compressionMethod !== METHOD_STORE && compressionMethod !== METHOD_DEFLATE) {
      return failRead(
        "unsupported_compression",
        `Phương thức nén ZIP (${compressionMethod}) của tệp "${inspected.normalized}" không được hỗ trợ.`
      )
    }

    if (uncompressedSize > maxEntryBytes) {
      return failRead("entry_too_large", `Tệp "${inspected.normalized}" vượt quá giới hạn dung lượng giải nén.`)
    }

    if (compressionMethod === METHOD_STORE && compressedSize !== uncompressedSize) {
      return failRead("size_mismatch", `Kích thước lưu trữ của tệp "${inspected.normalized}" không khớp.`)
    }

    if (localHeaderOffset + LFH_FIXED_BYTES > cdOffset) {
      return failRead("invalid_archive", "Vị trí tiêu đề cục bộ của tệp trong ZIP không hợp lệ.")
    }
    if (view.getUint32(localHeaderOffset, true) !== SIG_LOCAL_FILE_HEADER) {
      return failRead("invalid_archive", "Chữ ký tiêu đề cục bộ của tệp trong ZIP không hợp lệ.")
    }

    const lfhFlags = view.getUint16(localHeaderOffset + 6, true)
    const lfhMethod = view.getUint16(localHeaderOffset + 8, true)
    const lfhCrc = view.getUint32(localHeaderOffset + 14, true)
    const lfhCompSize = view.getUint32(localHeaderOffset + 18, true)
    const lfhUncompSize = view.getUint32(localHeaderOffset + 22, true)
    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true)
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true)

    if ((lfhFlags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED)) !== 0) {
      return failRead("encrypted_entry", `Tệp "${inspected.normalized}" bị đánh dấu mã hóa ở tiêu đề cục bộ.`)
    }

    if (lfhMethod !== compressionMethod) {
      return failRead("invalid_archive", `Phương thức nén không nhất quán cho tệp "${inspected.normalized}".`)
    }

    const dataStart = localHeaderOffset + LFH_FIXED_BYTES + lfhNameLen + lfhExtraLen
    const dataEnd = dataStart + compressedSize
    if (dataStart > cdOffset || dataEnd > cdOffset) {
      return failRead("invalid_archive", `Dữ liệu của tệp "${inspected.normalized}" vượt quá ranh giới tệp ZIP.`)
    }

    const lfhNameStart = localHeaderOffset + LFH_FIXED_BYTES
    const lfhNameBytes = bytes.subarray(lfhNameStart, lfhNameStart + lfhNameLen)
    if (lfhNameLen !== nameLen || !bytesEqual(lfhNameBytes, cdNameBytes)) {
      return failRead(
        "invalid_archive",
        `Tên tệp trong tiêu đề cục bộ không khớp danh mục trung tâm cho "${inspected.normalized}".`
      )
    }

    if (hasZip64ExtraField(bytes, localHeaderOffset + LFH_FIXED_BYTES + lfhNameLen, lfhExtraLen)) {
      return failRead("zip64_unsupported", "Tiêu đề cục bộ chứa trường mở rộng ZIP64 không được hỗ trợ.")
    }

    if ((lfhFlags & FLAG_DATA_DESCRIPTOR) === 0) {
      if (lfhCompSize === 0xffffffff || lfhUncompSize === 0xffffffff) {
        return failRead("zip64_unsupported", "Tiêu đề cục bộ chứa kích thước ZIP64 không được hỗ trợ.")
      }
      if (lfhCompSize !== compressedSize || lfhUncompSize !== uncompressedSize || lfhCrc !== expectedCrc32) {
        return failRead(
          "invalid_archive",
          `Tiêu đề cục bộ không khớp danh mục trung tâm cho "${inspected.normalized}".`
        )
      }
    }

    if (seenNormalizedPaths.has(inspected.normalized)) {
      return failRead("duplicate_entry", `Phát hiện tệp trùng lặp trong ZIP: ${inspected.normalized}`)
    }
    seenNormalizedPaths.add(inspected.normalized)

    parsedEntries.push({
      name: inspected.normalized,
      compressionMethod,
      expectedCrc32,
      compressedSize,
      uncompressedSize,
      dataStart,
      dataEnd,
    })

    pos = nextPos
  }

  if (pos !== cdEnd) {
    return failRead("invalid_archive", "Danh mục trung tâm của tệp ZIP có dữ liệu thừa không hợp lệ.")
  }

  let unwrappedRootDir: string | null = null
  if (parsedEntries.length > 0) {
    const firstSegments = parsedEntries[0].name.split("/")
    if (firstSegments.length >= 2) {
      const candidateRoot = firstSegments[0]
      const prefix = `${candidateRoot}/`
      const allUnderSingleRoot = parsedEntries.every(
        (entry) => entry.name.startsWith(prefix) && entry.name.length > prefix.length
      )
      if (allUnderSingleRoot) {
        const seenUnwrapped = new Set<string>()
        for (const entry of parsedEntries) {
          const stripped = entry.name.slice(prefix.length)
          if (!hasStrictNormalizedSegments(stripped)) {
            return failRead("invalid_path", "Đường dẫn không hợp lệ sau khi bóc thư mục gốc chung.")
          }
          if (seenUnwrapped.has(stripped)) {
            return failRead("duplicate_entry", `Phát hiện tệp trùng lặp sau khi bóc thư mục gốc: ${stripped}`)
          }
          seenUnwrapped.add(stripped)
        }
        for (const entry of parsedEntries) {
          entry.name = entry.name.slice(prefix.length)
        }
        unwrappedRootDir = candidateRoot
      }
    }
  }

  const extracted: ZipReadEntry[] = []
  let cumulativeUncompressedBytes = 0

  for (const entry of parsedEntries) {
    const remainingTotalBytes = maxTotalUncompressedBytes - cumulativeUncompressedBytes
    if (remainingTotalBytes < 0) {
      return failRead("total_too_large", "Tổng dung lượng giải nén vượt quá giới hạn an toàn cho phép.")
    }

    const compressedSlice = bytes.subarray(entry.dataStart, entry.dataEnd)
    let entryData: Uint8Array<ArrayBuffer>

    if (entry.compressionMethod === METHOD_STORE) {
      if (compressedSlice.byteLength > maxEntryBytes) {
        return failRead("entry_too_large", `Tệp "${entry.name}" vượt quá giới hạn dung lượng cho phép.`)
      }
      if (compressedSlice.byteLength > remainingTotalBytes) {
        return failRead("total_too_large", "Tổng dung lượng giải nén của tệp ZIP vượt quá giới hạn cho phép.")
      }
      entryData = new Uint8Array(compressedSlice.byteLength)
      entryData.set(compressedSlice)
    } else {
      if (typeof DecompressionStream !== "function") {
        return failRead("deflate_unavailable", DEFLATE_UNAVAILABLE_MESSAGE)
      }

      const inflated = await inflateDeflateRawBounded(compressedSlice, maxEntryBytes, remainingTotalBytes)
      if (!inflated.ok) {
        if (inflated.code === "deflate_unavailable") {
          return failRead("deflate_unavailable", DEFLATE_UNAVAILABLE_MESSAGE)
        }
        if (inflated.code === "entry_too_large") {
          return failRead("entry_too_large", `Tệp "${entry.name}" có dung lượng giải nén vượt quá giới hạn an toàn.`)
        }
        if (inflated.code === "total_too_large") {
          return failRead(
            "total_too_large",
            "Tổng dung lượng giải nén của tệp ZIP vượt quá giới hạn an toàn (nghi ngờ ZIP bomb)."
          )
        }
        return failRead("decompress_failed", `Không thể giải nén tệp "${entry.name}" do dữ liệu DEFLATE bị lỗi.`)
      }

      if (inflated.bytes.byteLength !== entry.uncompressedSize) {
        return failRead(
          "size_mismatch",
          `Kích thước sau giải nén của tệp "${entry.name}" không khớp với khai báo trong tệp ZIP.`
        )
      }
      entryData = inflated.bytes
    }

    const actualCrc = crc32(entryData)
    if (actualCrc !== entry.expectedCrc32) {
      return failRead("crc_mismatch", `Mã kiểm tra CRC-32 của tệp "${entry.name}" không khớp (tệp có thể bị hỏng).`)
    }

    cumulativeUncompressedBytes += entryData.byteLength
    extracted.push({
      name: entry.name,
      bytes: entryData,
      compressionMethod: entry.compressionMethod,
      crc32: actualCrc,
    })
  }

  return {
    ok: true,
    entries: extracted,
    unwrappedRootDir,
    ignoredJunkCount,
  }
}
