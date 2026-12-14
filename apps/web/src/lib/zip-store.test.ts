import { describe, expect, it, vi } from "vitest"

import {
  buildZipStore,
  crc32,
  readZipArchive,
  ZIP_MAX_ARCHIVE_BYTES,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES,
  ZipStoreError,
} from "./zip-store"

const UTF8_ENCODER = new TextEncoder()
const UTF8_DECODER = new TextDecoder()

interface RawZipSpecEntry {
  name: string | Uint8Array
  lfhName?: string | Uint8Array
  compressedData: Uint8Array
  uncompressedSize: number
  crc: number
  method: number
  flags?: number
  lfhFlags?: number
  lfhMethod?: number
  lfhCrc?: number
  lfhCompSize?: number
  lfhUncompSize?: number
  versionMadeBy?: number
  externalAttrs?: number
  cdDiskStart?: number
  cdExtra?: Uint8Array
  lfhExtra?: Uint8Array
}

interface RawZipOptions {
  diskNumber?: number
  cdStartDisk?: number
  diskEntries?: number
  totalEntries?: number
  comment?: Uint8Array
  prependZip64Locator?: boolean
}

function buildCustomRawZip(entries: readonly RawZipSpecEntry[], options: RawZipOptions = {}): Uint8Array<ArrayBuffer> {
  const localParts: Uint8Array[] = []
  const cdParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = typeof entry.name === "string" ? UTF8_ENCODER.encode(entry.name) : entry.name
    let lfhNameBytes = nameBytes
    if (entry.lfhName !== undefined) {
      lfhNameBytes = typeof entry.lfhName === "string" ? UTF8_ENCODER.encode(entry.lfhName) : entry.lfhName
    }
    const flags = entry.flags ?? 0x0800
    const lfhFlags = entry.lfhFlags ?? flags
    const lfhMethod = entry.lfhMethod ?? entry.method
    const lfhExtra = entry.lfhExtra ?? new Uint8Array(0)
    const cdExtra = entry.cdExtra ?? new Uint8Array(0)
    const hasDataDescriptor = (lfhFlags & 0x0008) !== 0

    const lfh = new Uint8Array(30 + lfhNameBytes.byteLength + lfhExtra.byteLength + entry.compressedData.byteLength)
    const lfhView = new DataView(lfh.buffer)
    lfhView.setUint32(0, 0x04034b50, true)
    lfhView.setUint16(4, 20, true)
    lfhView.setUint16(6, lfhFlags, true)
    lfhView.setUint16(8, lfhMethod, true)
    lfhView.setUint16(10, 0, true)
    lfhView.setUint16(12, 0x5c21, true)
    lfhView.setUint32(14, entry.lfhCrc ?? (hasDataDescriptor ? 0 : entry.crc), true)
    lfhView.setUint32(18, entry.lfhCompSize ?? (hasDataDescriptor ? 0 : entry.compressedData.byteLength), true)
    lfhView.setUint32(22, entry.lfhUncompSize ?? (hasDataDescriptor ? 0 : entry.uncompressedSize), true)
    lfhView.setUint16(26, lfhNameBytes.byteLength, true)
    lfhView.setUint16(28, lfhExtra.byteLength, true)
    lfh.set(lfhNameBytes, 30)
    lfh.set(lfhExtra, 30 + lfhNameBytes.byteLength)
    lfh.set(entry.compressedData, 30 + lfhNameBytes.byteLength + lfhExtra.byteLength)

    const cd = new Uint8Array(46 + nameBytes.byteLength + cdExtra.byteLength)
    const cdView = new DataView(cd.buffer)
    cdView.setUint32(0, 0x02014b50, true)
    cdView.setUint16(4, entry.versionMadeBy ?? 20, true)
    cdView.setUint16(6, 20, true)
    cdView.setUint16(8, flags, true)
    cdView.setUint16(10, entry.method, true)
    cdView.setUint16(12, 0, true)
    cdView.setUint16(14, 0x5c21, true)
    cdView.setUint32(16, entry.crc, true)
    cdView.setUint32(20, entry.compressedData.byteLength, true)
    cdView.setUint32(24, entry.uncompressedSize, true)
    cdView.setUint16(28, nameBytes.byteLength, true)
    cdView.setUint16(30, cdExtra.byteLength, true)
    cdView.setUint16(32, 0, true)
    cdView.setUint16(34, entry.cdDiskStart ?? 0, true)
    cdView.setUint16(36, 0, true)
    cdView.setUint32(38, entry.externalAttrs ?? 0, true)
    cdView.setUint32(42, offset, true)
    cd.set(nameBytes, 46)
    cd.set(cdExtra, 46 + nameBytes.byteLength)

    localParts.push(lfh)
    cdParts.push(cd)
    offset += lfh.byteLength
  }

  const cdOffset = offset
  const cdSize = cdParts.reduce((sum, part) => sum + part.byteLength, 0)
  const zip64Locator = options.prependZip64Locator ? new Uint8Array(20) : new Uint8Array(0)
  if (zip64Locator.byteLength === 20) {
    new DataView(zip64Locator.buffer).setUint32(0, 0x07064b50, true)
  }

  const comment = options.comment ?? new Uint8Array(0)
  const eocd = new Uint8Array(22 + comment.byteLength)
  const eocdView = new DataView(eocd.buffer)
  eocdView.setUint32(0, 0x06054b50, true)
  eocdView.setUint16(4, options.diskNumber ?? 0, true)
  eocdView.setUint16(6, options.cdStartDisk ?? 0, true)
  eocdView.setUint16(8, options.diskEntries ?? entries.length, true)
  eocdView.setUint16(10, options.totalEntries ?? entries.length, true)
  eocdView.setUint32(12, cdSize, true)
  eocdView.setUint32(16, cdOffset, true)
  eocdView.setUint16(20, comment.byteLength, true)
  eocd.set(comment, 22)

  const totalSize = cdOffset + cdSize + zip64Locator.byteLength + eocd.byteLength
  const out = new Uint8Array(totalSize)
  let pos = 0
  for (const part of localParts) {
    out.set(part, pos)
    pos += part.byteLength
  }
  for (const part of cdParts) {
    out.set(part, pos)
    pos += part.byteLength
  }
  out.set(zip64Locator, pos)
  pos += zip64Locator.byteLength
  out.set(eocd, pos)
  return out
}

async function compressDeflateRaw(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const cs = new CompressionStream("deflate-raw")
  const writer = cs.writable.getWriter()
  const reader = cs.readable.getReader()
  const exact = new Uint8Array(data.byteLength)
  exact.set(data)

  const writePromise = (async () => {
    await writer.write(exact)
    await writer.close()
  })()

  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      total += value.byteLength
    }
  }
  await writePromise

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

describe("zip-store", () => {
  it("exports expected safety constants", () => {
    expect(ZIP_MAX_ARCHIVE_BYTES).toBe(50 * 1024 * 1024)
    expect(ZIP_MAX_ENTRY_BYTES).toBe(50 * 1024 * 1024)
    expect(ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES).toBe(100 * 1024 * 1024)
    expect(ZIP_MAX_ENTRIES).toBe(100)
  })

  it("computes standard IEEE 802.3 CRC-32 vectors", () => {
    expect(crc32(new Uint8Array(0))).toBe(0x00000000)
    expect(crc32(UTF8_ENCODER.encode("123456789"))).toBe(0xcbf43926)
    expect(crc32(UTF8_ENCODER.encode("Give Nghị định 93/2021"))).toBe(
      crc32(new Uint8Array(UTF8_ENCODER.encode("Give Nghị định 93/2021")))
    )
  })

  it("round-trips STORE entries deterministically regardless of input order", async () => {
    const binary = new Uint8Array([0, 1, 2, 127, 128, 254, 255])
    const zipA = buildZipStore(
      [
        { name: "z-file.txt", content: "Xin chào Việt Nam" },
        { name: "a-empty.txt", content: "" },
        { name: "bin/data.bin", content: binary },
      ],
      { modifiedAtIso: "2026-12-14T08:30:42.000Z" }
    )
    const zipB = buildZipStore(
      [
        { name: "bin/data.bin", content: binary },
        { name: "z-file.txt", content: "Xin chào Việt Nam" },
        { name: "a-empty.txt", content: "" },
      ],
      { modifiedAtIso: "2026-12-14T08:30:42.000Z" }
    )

    expect(zipA).toEqual(zipB)

    const view = new DataView(zipA.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint16(6, true)).toBe(0x0800)
    expect(view.getUint16(8, true)).toBe(0)

    const read = await readZipArchive(zipA)
    expect(read.ok).toBe(true)
    if (!read.ok) return

    expect(read.unwrappedRootDir).toBeNull()
    expect(read.ignoredJunkCount).toBe(0)
    expect(read.entries.map((entry) => entry.name)).toEqual(["a-empty.txt", "bin/data.bin", "z-file.txt"])
    expect(read.entries[0].bytes.byteLength).toBe(0)
    expect(read.entries[1].bytes).toEqual(binary)
    expect(UTF8_DECODER.decode(read.entries[2].bytes)).toBe("Xin chào Việt Nam")
    expect(read.entries[2].compressionMethod).toBe(0)
  })

  it("clamps DOS dates below 1980, above 2107, and falls back on invalid ISO timestamps", () => {
    const low = buildZipStore([{ name: "a.txt", content: "a" }], { modifiedAtIso: "1970-01-01T00:00:00Z" })
    const high = buildZipStore([{ name: "a.txt", content: "a" }], { modifiedAtIso: "2200-05-05T12:00:00Z" })
    const invalid = buildZipStore([{ name: "a.txt", content: "a" }], { modifiedAtIso: "not-a-date" })
    const fallback = buildZipStore([{ name: "a.txt", content: "a" }])

    const lowView = new DataView(low.buffer)
    expect(lowView.getUint16(10, true)).toBe(0)
    expect(lowView.getUint16(12, true)).toBe((0 << 9) | (1 << 5) | 1)

    const highView = new DataView(high.buffer)
    expect(highView.getUint16(12, true)).toBe((127 << 9) | (12 << 5) | 31)

    expect(invalid).toEqual(fallback)
  })

  it("rejects invalid paths, duplicates, and cap violations on write", () => {
    for (const badName of ["", "../a.txt", "a/../b.txt", "/abs.txt", "dir/", "a\\b.txt", "C:a.txt", "a\u0000b.txt"]) {
      expect(() => buildZipStore([{ name: badName, content: "x" }])).toThrow(ZipStoreError)
    }

    const dupEntries = [
      { name: "dup.txt", content: "1" },
      { name: "dup.txt", content: "2" },
    ]
    expect(() => buildZipStore(dupEntries)).toThrow(ZipStoreError)

    const pairEntries = [
      { name: "1.txt", content: "a" },
      { name: "2.txt", content: "b" },
    ]
    expect(() => buildZipStore(pairEntries, { maxEntries: 1 })).toThrow(ZipStoreError)

    expect(() => buildZipStore([{ name: "big.txt", content: "12345" }], { maxEntryBytes: 4 })).toThrow(ZipStoreError)
    const twoChunks = [
      { name: "1.txt", content: "123" },
      { name: "2.txt", content: "456" },
    ]
    expect(() => buildZipStore(twoChunks, { maxTotalUncompressedBytes: 5 })).toThrow(ZipStoreError)
  })

  it("reads real DEFLATE (method 8) archives including data-descriptor flag bit 3 and ZIP comments", async () => {
    const text = "Báo cáo minh bạch Nghị định 93/2021 - ".repeat(40)
    const rawBytes = UTF8_ENCODER.encode(text)
    const compressed = await compressDeflateRaw(rawBytes)

    const zipBytes = buildCustomRawZip(
      [
        {
          name: "bao-cao.txt",
          compressedData: compressed,
          uncompressedSize: rawBytes.byteLength,
          crc: crc32(rawBytes),
          method: 8,
          flags: 0x0808,
        },
      ],
      { comment: UTF8_ENCODER.encode("Give archive comment") }
    )

    const result = await readZipArchive(zipBytes)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.entries).toHaveLength(1)
    expect(result.entries[0].name).toBe("bao-cao.txt")
    expect(result.entries[0].compressionMethod).toBe(8)
    expect(UTF8_DECODER.decode(result.entries[0].bytes)).toBe(text)
  })

  it("aborts streaming DEFLATE ZIP bombs immediately when exceeding entry or cumulative caps", async () => {
    const bombPlaintext = new Uint8Array(256 * 1024)
    const bombCompressed = await compressDeflateRaw(bombPlaintext)
    expect(bombCompressed.byteLength).toBeLessThan(2048)

    // Spoof declared uncompressedSize to 64 bytes so only streaming enforcement catches it
    const spoofedBombZip = buildCustomRawZip([
      {
        name: "bomb.txt",
        compressedData: bombCompressed,
        uncompressedSize: 64,
        crc: crc32(bombPlaintext),
        method: 8,
        flags: 0x0808,
      },
    ])

    const singleCapResult = await readZipArchive(spoofedBombZip, {
      maxEntryBytes: 1024,
      maxTotalUncompressedBytes: 4096,
    })
    expect(singleCapResult.ok).toBe(false)
    if (!singleCapResult.ok) {
      expect(singleCapResult.code).toBe("entry_too_large")
    }

    const mediumPayload = new Uint8Array(2048)
    mediumPayload.fill(65)
    const mediumCompressed = await compressDeflateRaw(mediumPayload)
    const multiEntryZip = buildCustomRawZip([
      {
        name: "part-1.txt",
        compressedData: mediumCompressed,
        uncompressedSize: mediumPayload.byteLength,
        crc: crc32(mediumPayload),
        method: 8,
      },
      {
        name: "part-2.txt",
        compressedData: mediumCompressed,
        uncompressedSize: mediumPayload.byteLength,
        crc: crc32(mediumPayload),
        method: 8,
      },
    ])

    const totalCapResult = await readZipArchive(multiEntryZip, {
      maxEntryBytes: 4096,
      maxTotalUncompressedBytes: 3000,
    })
    expect(totalCapResult.ok).toBe(false)
    if (!totalCapResult.ok) {
      expect(totalCapResult.code).toBe("total_too_large")
    }
  })

  it("rejects CRC-32 corruption, corrupt DEFLATE, encrypted, unknown method, ZIP64, and multi-disk", async () => {
    const validZip = buildZipStore([{ name: "report.json", content: '{"paidVnd":"1000"}' }])
    const corruptedZip = validZip.slice()
    const payloadOffset = 30 + "report.json".length
    corruptedZip[payloadOffset] ^= 0xff

    const crcRes = await readZipArchive(corruptedZip)
    expect(crcRes.ok).toBe(false)
    if (!crcRes.ok) expect(crcRes.code).toBe("crc_mismatch")

    const badDeflate = buildCustomRawZip([
      {
        name: "bad.bin",
        compressedData: new Uint8Array([0xff, 0xff, 0xff, 0xff]),
        uncompressedSize: 4,
        crc: 0,
        method: 8,
      },
    ])
    const deflateRes = await readZipArchive(badDeflate)
    expect(deflateRes.ok).toBe(false)
    if (!deflateRes.ok) expect(deflateRes.code).toBe("decompress_failed")

    const encrypted = buildCustomRawZip([
      {
        name: "secret.txt",
        compressedData: UTF8_ENCODER.encode("abc"),
        uncompressedSize: 3,
        crc: crc32(UTF8_ENCODER.encode("abc")),
        method: 0,
        flags: 0x0001,
      },
    ])
    const encRes = await readZipArchive(encrypted)
    expect(encRes.ok).toBe(false)
    if (!encRes.ok) expect(encRes.code).toBe("encrypted_entry")

    const unsupportedMethod = buildCustomRawZip([
      {
        name: "bzip.txt",
        compressedData: UTF8_ENCODER.encode("abc"),
        uncompressedSize: 3,
        crc: crc32(UTF8_ENCODER.encode("abc")),
        method: 12,
      },
    ])
    const methodRes = await readZipArchive(unsupportedMethod)
    expect(methodRes.ok).toBe(false)
    if (!methodRes.ok) expect(methodRes.code).toBe("unsupported_compression")

    const zip64 = buildCustomRawZip(
      [
        {
          name: "a.txt",
          compressedData: UTF8_ENCODER.encode("a"),
          uncompressedSize: 1,
          crc: crc32(UTF8_ENCODER.encode("a")),
          method: 0,
        },
      ],
      { prependZip64Locator: true }
    )
    const zip64Res = await readZipArchive(zip64)
    expect(zip64Res.ok).toBe(false)
    if (!zip64Res.ok) expect(zip64Res.code).toBe("zip64_unsupported")

    const multidisk = buildCustomRawZip(
      [
        {
          name: "a.txt",
          compressedData: UTF8_ENCODER.encode("a"),
          uncompressedSize: 1,
          crc: crc32(UTF8_ENCODER.encode("a")),
          method: 0,
        },
      ],
      { diskNumber: 1 }
    )
    const multiRes = await readZipArchive(multidisk)
    expect(multiRes.ok).toBe(false)
    if (!multiRes.ok) expect(multiRes.code).toBe("multidisk_unsupported")
  })

  it("rejects path traversal, drive letters, control chars, duplicate paths, and archive/entry caps", async () => {
    const payload = UTF8_ENCODER.encode("x")
    const checksum = crc32(payload)

    for (const badName of [
      "../evil.txt",
      "ho-so/../../evil.txt",
      "__MACOSX/../evil.txt",
      "/etc/passwd",
      "\\windows\\system32",
      "C:/evil.txt",
      "bad\u0000name.txt",
      "a//b.txt",
      "./a.txt",
    ]) {
      const zip = buildCustomRawZip([
        { name: badName, compressedData: payload, uncompressedSize: 1, crc: checksum, method: 0 },
      ])
      const res = await readZipArchive(zip)
      expect(res.ok, badName).toBe(false)
      if (!res.ok) expect(res.code, badName).toBe("invalid_path")
    }

    const dupZip = buildCustomRawZip([
      { name: "dir/file.txt", compressedData: payload, uncompressedSize: 1, crc: checksum, method: 0 },
      { name: "dir\\file.txt", compressedData: payload, uncompressedSize: 1, crc: checksum, method: 0 },
    ])
    const dupRes = await readZipArchive(dupZip)
    expect(dupRes.ok).toBe(false)
    if (!dupRes.ok) expect(dupRes.code).toBe("duplicate_entry")

    const smallZip = buildZipStore([
      { name: "a.txt", content: "1" },
      { name: "b.txt", content: "2" },
    ])
    const archiveCapRes = await readZipArchive(smallZip, { maxArchiveBytes: 10 })
    expect(archiveCapRes.ok).toBe(false)
    if (!archiveCapRes.ok) expect(archiveCapRes.code).toBe("archive_too_large")

    const entryCountRes = await readZipArchive(smallZip, { maxEntries: 1 })
    expect(entryCountRes.ok).toBe(false)
    if (!entryCountRes.ok) expect(entryCountRes.code).toBe("too_many_entries")
  })

  it("filters OS junk entries and unwraps a single common top-level directory", async () => {
    const manifestBytes = UTF8_ENCODER.encode("# manifest\n")
    const reportBytes = UTF8_ENCODER.encode('{"ok":true}')
    const emptyBytes = new Uint8Array(0)

    const zip = buildCustomRawZip([
      { name: "ho-so-nd93/", compressedData: emptyBytes, uncompressedSize: 0, crc: 0, method: 0 },
      {
        name: "ho-so-nd93/MANIFEST.txt",
        compressedData: manifestBytes,
        uncompressedSize: manifestBytes.byteLength,
        crc: crc32(manifestBytes),
        method: 0,
      },
      {
        name: "ho-so-nd93/bao-cao.json",
        compressedData: reportBytes,
        uncompressedSize: reportBytes.byteLength,
        crc: crc32(reportBytes),
        method: 0,
      },
      { name: "ho-so-nd93/.DS_Store", compressedData: emptyBytes, uncompressedSize: 0, crc: 0, method: 0 },
      { name: "ho-so-nd93/Thumbs.db", compressedData: emptyBytes, uncompressedSize: 0, crc: 0, method: 0 },
      {
        name: "__MACOSX/ho-so-nd93/._bao-cao.json",
        compressedData: emptyBytes,
        uncompressedSize: 0,
        crc: 0,
        method: 0,
      },
    ])

    const res = await readZipArchive(zip)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.unwrappedRootDir).toBe("ho-so-nd93")
    expect(res.ignoredJunkCount).toBe(4)
    expect(res.entries.map((entry) => entry.name)).toEqual(["MANIFEST.txt", "bao-cao.json"])
    expect(UTF8_DECODER.decode(res.entries[1].bytes)).toBe('{"ok":true}')
  })

  it("returns deflate_unavailable gracefully when DecompressionStream is missing", async () => {
    const raw = UTF8_ENCODER.encode("hello deflate")
    const compressed = await compressDeflateRaw(raw)
    const zip = buildCustomRawZip([
      {
        name: "hello.txt",
        compressedData: compressed,
        uncompressedSize: raw.byteLength,
        crc: crc32(raw),
        method: 8,
      },
    ])

    const originalDecompressionStream = globalThis.DecompressionStream
    vi.stubGlobal("DecompressionStream", undefined)
    try {
      const res = await readZipArchive(zip)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.code).toBe("deflate_unavailable")
        expect(res.message).toContain("DecompressionStream")
      }
    } finally {
      vi.stubGlobal("DecompressionStream", originalDecompressionStream)
    }
  })

  it("rejects Local File Header vs Central Directory filename mismatches", async () => {
    const payload = UTF8_ENCODER.encode('{"paidVnd":"1000"}')
    const sameLengthMismatch = buildCustomRawZip([
      {
        name: "bao-cao.json",
        lfhName: "bao-ca0.json",
        compressedData: payload,
        uncompressedSize: payload.byteLength,
        crc: crc32(payload),
        method: 0,
      },
    ])
    const resSameLen = await readZipArchive(sameLengthMismatch)
    expect(resSameLen.ok).toBe(false)
    if (!resSameLen.ok) expect(resSameLen.code).toBe("invalid_archive")

    const diffLengthMismatch = buildCustomRawZip([
      {
        name: "bao-cao.json",
        lfhName: "other.json",
        compressedData: payload,
        uncompressedSize: payload.byteLength,
        crc: crc32(payload),
        method: 0,
      },
    ])
    const resDiffLen = await readZipArchive(diffLengthMismatch)
    expect(resDiffLen.ok).toBe(false)
    if (!resDiffLen.ok) expect(resDiffLen.code).toBe("invalid_archive")
  })

  it("returns deflate_unavailable when DecompressionStream throws TypeError for deflate-raw", async () => {
    const raw = UTF8_ENCODER.encode("hello deflate-raw error")
    const compressed = await compressDeflateRaw(raw)
    const zip = buildCustomRawZip([
      {
        name: "hello.txt",
        compressedData: compressed,
        uncompressedSize: raw.byteLength,
        crc: crc32(raw),
        method: 8,
      },
    ])

    const originalDecompressionStream = globalThis.DecompressionStream
    class ThrowingDecompressionStream {
      constructor() {
        throw new TypeError("Unsupported compression format: deflate-raw")
      }
    }
    vi.stubGlobal("DecompressionStream", ThrowingDecompressionStream)
    try {
      const res = await readZipArchive(zip)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe("deflate_unavailable")
    } finally {
      vi.stubGlobal("DecompressionStream", originalDecompressionStream)
    }
  })

  it("rejects Unix symlink entries while accepting regular Unix files", async () => {
    const targetBytes = UTF8_ENCODER.encode("/etc/passwd")
    const symlinkZip = buildCustomRawZip([
      {
        name: "link.txt",
        compressedData: targetBytes,
        uncompressedSize: targetBytes.byteLength,
        crc: crc32(targetBytes),
        method: 0,
        versionMadeBy: (3 << 8) | 20,
        externalAttrs: 0xa1ff0000,
      },
    ])
    const symlinkRes = await readZipArchive(symlinkZip)
    expect(symlinkRes.ok).toBe(false)
    if (!symlinkRes.ok) expect(symlinkRes.code).toBe("invalid_path")

    const regularBytes = UTF8_ENCODER.encode("safe regular file")
    const regularZip = buildCustomRawZip([
      {
        name: "regular.txt",
        compressedData: regularBytes,
        uncompressedSize: regularBytes.byteLength,
        crc: crc32(regularBytes),
        method: 0,
        versionMadeBy: (3 << 8) | 20,
        externalAttrs: 0x81a40000,
      },
    ])
    const regularRes = await readZipArchive(regularZip)
    expect(regularRes.ok).toBe(true)
    if (regularRes.ok) {
      expect(regularRes.entries).toHaveLength(1)
      expect(UTF8_DECODER.decode(regularRes.entries[0].bytes)).toBe("safe regular file")
    }
  })

  it("reads a valid archive from a Uint8Array subarray with non-zero byteOffset", async () => {
    const zip = buildZipStore([{ name: "report.json", content: '{"ok":true}' }])
    const padded = new Uint8Array(zip.byteLength + 13)
    padded.fill(0xaa)
    padded.set(zip, 5)
    const sliceView = padded.subarray(5, 5 + zip.byteLength)
    expect(sliceView.byteOffset).toBe(5)

    const res = await readZipArchive(sliceView)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.entries).toHaveLength(1)
      expect(res.entries[0].name).toBe("report.json")
      expect(UTF8_DECODER.decode(res.entries[0].bytes)).toBe('{"ok":true}')
    }
  })
})
