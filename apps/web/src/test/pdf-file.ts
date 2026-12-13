import { deflateSync } from "node:zlib"

/**
 * Zero-dependency synthetic `%PDF-1.4` generator for Vietnamese bank statement tests
 * (DOS/Give#623). Test-only: the app never generates PDF files in runtime code.
 *
 * Features:
 * - Spec-compliant `%PDF-1.4` header, object table, exact byte-offset `xref`, and `trailer`.
 * - Compressed `/FlateDecode` page content streams (`node:zlib` `deflateSync`).
 * - Type0 / CIDFontType2 font with `/Identity-H` encoding and `/ToUnicode` CMap supporting
 *   full Vietnamese Unicode diacritics (`Ngày giao dịch`, `Phát sinh có`, `Nguyễn Văn Mẫu`,
 *   `Ủng hộ nước sạch`).
 * - Helpers for multi-page bank statements (repeated headers, pagination `Trang 1/2`,
 *   wrapped descriptions, split date+time / VCB doc codes), scanned image-only PDFs,
 *   and encrypted PDFs triggering `PasswordException`.
 */

export interface PdfTextOp {
  text: string
  x: number
  y: number
  fontSize?: number
}

export interface PdfPageSpec {
  width?: number
  height?: number
  texts?: readonly PdfTextOp[]
  includeImage?: boolean
}

const DEFAULT_PAGE_WIDTH = 595
const DEFAULT_PAGE_HEIGHT = 842
const DEFAULT_GLYPH_WIDTH_RATIO = 0.55 // matches /DW 550

function hex4(codeUnit: number): string {
  return codeUnit.toString(16).toUpperCase().padStart(4, "0")
}

function encodeIdentityHex(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i += 1) {
    out += hex4(text.charCodeAt(i))
  }
  return out
}

function buildToUnicodeCMap(usedCodeUnits: ReadonlySet<number>): string {
  const sorted = [...usedCodeUnits].sort((a, b) => a - b)
  const chunks: string[] = []

  // PDF CMap spec limits each beginbfchar block to at most 100 entries.
  for (let i = 0; i < sorted.length; i += 100) {
    const slice = sorted.slice(i, i + 100)
    const entries = slice.map((cp) => `<${hex4(cp)}> <${hex4(cp)}>`).join("\n")
    chunks.push(`${slice.length} beginbfchar\n${entries}\nendbfchar`)
  }

  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...chunks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n")
}

interface PdfObjectEntry {
  id: number
  body: Buffer
}

function makeStreamBody(dictEntries: string, rawBytes: Buffer, compress = true): Buffer {
  const payload = compress ? deflateSync(rawBytes) : rawBytes
  const filterPart = compress ? " /Filter /FlateDecode" : ""
  const header = Buffer.from(`<< ${dictEntries}${filterPart} /Length ${payload.length} >>\nstream\n`, "latin1")
  const footer = Buffer.from("\nendstream", "latin1")
  return Buffer.concat([header, payload, footer])
}

function serializePdf(objects: readonly PdfObjectEntry[], rootId: number, extraTrailer = ""): Uint8Array {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", "latin1")]
  let offset = parts[0].length

  const offsets = new Map<number, number>()
  const maxId = objects.reduce((m, o) => Math.max(m, o.id), 0)

  for (const obj of objects) {
    offsets.set(obj.id, offset)
    const head = Buffer.from(`${obj.id} 0 obj\n`, "latin1")
    const tail = Buffer.from("\nendobj\n", "latin1")
    parts.push(head, obj.body, tail)
    offset += head.length + obj.body.length + tail.length
  }

  const xrefOffset = offset
  const xrefLines: string[] = [`xref\n0 ${maxId + 1}\n`, "0000000000 65535 f \n"]
  for (let id = 1; id <= maxId; id += 1) {
    const objOffset = offsets.get(id)
    if (objOffset === undefined) {
      xrefLines.push("0000000000 65535 f \n")
    } else {
      xrefLines.push(`${String(objOffset).padStart(10, "0")} 00000 n \n`)
    }
  }

  const trailer = `trailer\n<< /Size ${maxId + 1} /Root ${rootId} 0 R${extraTrailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  parts.push(Buffer.from(xrefLines.join("") + trailer, "latin1"))

  return new Uint8Array(Buffer.concat(parts))
}

/**
 * Builds a spec-compliant multi-page `%PDF-1.4` binary with positioned Unicode text
 * and optional image XObjects.
 */
export function buildSyntheticPdf(pages: readonly PdfPageSpec[]): Uint8Array {
  const usedCodeUnits = new Set<number>()
  // Always seed basic ASCII space so CMap is never empty.
  usedCodeUnits.add(0x20)
  for (const page of pages) {
    for (const op of page.texts ?? []) {
      for (let i = 0; i < op.text.length; i += 1) {
        usedCodeUnits.add(op.text.charCodeAt(i))
      }
    }
  }

  const objects: PdfObjectEntry[] = []
  let nextId = 1
  const alloc = () => nextId++

  const catalogId = alloc()
  const pagesId = alloc()
  const fontId = alloc()
  const cidFontId = alloc()
  const fontDescriptorId = alloc()
  const toUnicodeId = alloc()

  const anyImage = pages.some((p) => p.includeImage)
  const imageXObjId = anyImage ? alloc() : null

  const pageIds: number[] = []
  const pageObjects: PdfObjectEntry[] = []

  for (const page of pages) {
    const width = page.width ?? DEFAULT_PAGE_WIDTH
    const height = page.height ?? DEFAULT_PAGE_HEIGHT
    const contentId = alloc()
    const pageId = alloc()
    pageIds.push(pageId)

    const ops: string[] = []
    if (page.includeImage && imageXObjId !== null) {
      ops.push(`q ${width - 90} 0 0 ${height - 140} 45 70 cm /Im1 Do Q`)
    }
    for (const t of page.texts ?? []) {
      const fontSize = t.fontSize ?? 10
      ops.push(
        `BT /F1 ${fontSize} Tf 1 0 0 1 ${t.x.toFixed(2)} ${t.y.toFixed(2)} Tm <${encodeIdentityHex(t.text)}> Tj ET`
      )
    }

    const streamText = ops.join("\n")
    pageObjects.push({
      id: contentId,
      body: makeStreamBody("", Buffer.from(streamText, "latin1"), true),
    })

    const xObjPart = page.includeImage && imageXObjId !== null ? ` /XObject << /Im1 ${imageXObjId} 0 R >>` : ""
    pageObjects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${fontId} 0 R >>${xObjPart} >> /Contents ${contentId} 0 R >>`,
        "latin1"
      ),
    })
  }

  objects.push({
    id: catalogId,
    body: Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`, "latin1"),
  })
  objects.push({
    id: pagesId,
    body: Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
      "latin1"
    ),
  })
  objects.push({
    id: fontId,
    body: Buffer.from(
      `<< /Type /Font /Subtype /Type0 /BaseFont /GiveTestFont /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
      "latin1"
    ),
  })
  objects.push({
    id: cidFontId,
    body: Buffer.from(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /GiveTestFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 550 /FontDescriptor ${fontDescriptorId} 0 R >>`,
      "latin1"
    ),
  })
  objects.push({
    id: fontDescriptorId,
    body: Buffer.from(
      `<< /Type /FontDescriptor /FontName /GiveTestFont /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>`,
      "latin1"
    ),
  })
  objects.push({
    id: toUnicodeId,
    body: makeStreamBody("", Buffer.from(buildToUnicodeCMap(usedCodeUnits), "latin1"), true),
  })

  if (imageXObjId !== null) {
    // 2x2 RGB raw image (12 bytes) representing a scanned page raster.
    const rgbPixels = Buffer.from([240, 240, 240, 220, 220, 220, 200, 200, 200, 250, 250, 250])
    objects.push({
      id: imageXObjId,
      body: makeStreamBody(
        "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8",
        rgbPixels,
        false
      ),
    })
  }

  objects.push(...pageObjects)
  return serializePdf(objects, catalogId)
}

export interface SyntheticStatementColumn {
  /** Single-line header text or 2-line wrapped header array. */
  label: string | readonly string[]
  /** Left X coordinate (or right edge when `align === "right"`). */
  x: number
  align?: "left" | "right"
}

export interface VietnameseBankStatementPdfOptions {
  /** Preamble banner lines placed at the top of page 1 (and optionally repeated on pages 2..N). */
  preambleLines?: readonly string[]
  /** Table column definitions (supports 1-line and 2-line wrapped headers). */
  columns: readonly SyntheticStatementColumn[]
  /** Transaction rows; each cell may be a single string or multi-line wrapped array. */
  rows: readonly (readonly (string | readonly string[])[])[]
  /** Optional summary/total row rendered after the final transaction. */
  summaryRow?: readonly string[]
  /** Number of logical transaction rows per page (default: all on 1 page). */
  rowsPerPage?: number
  /** Repeat preamble banner on pages 2..N (default: true). */
  repeatBannerOnPages?: boolean
  /** Repeat column header row on pages 2..N (default: true). */
  repeatHeaderOnPages?: boolean
  /** Show `Trang X/Y` pagination line at bottom of every page (default: true). */
  showPageNumbers?: boolean
  /** Optional boilerplate footer rendered inside bottom-8% margin. */
  footerText?: string
  /** Page width in PDF points (default: 842 landscape A4 for wide bank tables). */
  pageWidth?: number
  /** Page height in PDF points (default: 595 landscape A4). */
  pageHeight?: number
  /** Base font size (default: 9). */
  fontSize?: number
}

function placedX(col: SyntheticStatementColumn, text: string, fontSize: number): number {
  if (col.align === "right") {
    return Math.max(10, col.x - text.length * fontSize * DEFAULT_GLYPH_WIDTH_RATIO)
  }
  return col.x
}

/**
 * Generates a realistic multi-page Vietnamese bank statement PDF (e.g. VCB, MB Bank,
 * BIDV, Agribank) with full Vietnamese diacritics, repeated headers, `Trang X/Y`
 * pagination, wrapped multi-line descriptions, and split date + time / doc-code rows.
 */
export function createVietnameseBankStatementPdf(options: VietnameseBankStatementPdfOptions): Uint8Array {
  const pageWidth = options.pageWidth ?? 842
  const pageHeight = options.pageHeight ?? 595
  const fontSize = options.fontSize ?? 9
  const lineStep = fontSize + 5
  const rowGap = 4
  const preambleLines = options.preambleLines ?? []
  const rowsPerPage = options.rowsPerPage ?? Math.max(options.rows.length, 1)
  const repeatBannerOnPages = options.repeatBannerOnPages ?? true
  const repeatHeaderOnPages = options.repeatHeaderOnPages ?? true
  const showPageNumbers = options.showPageNumbers ?? true

  const pageRowChunks: (readonly (readonly (string | readonly string[])[])[])[] = []
  for (let i = 0; i < options.rows.length; i += rowsPerPage) {
    pageRowChunks.push(options.rows.slice(i, i + rowsPerPage))
  }
  if (pageRowChunks.length === 0) {
    pageRowChunks.push([])
  }

  const totalPages = pageRowChunks.length
  const pages: PdfPageSpec[] = []

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const texts: PdfTextOp[] = []
    let y = pageHeight - 40

    if (pageIdx === 0 || repeatBannerOnPages) {
      for (const line of preambleLines) {
        texts.push({ text: line, x: 36, y, fontSize: fontSize + 1 })
        y -= lineStep + 1
      }
      y -= 6
    }

    if (pageIdx === 0 || repeatHeaderOnPages) {
      let maxHeaderLines = 1
      for (const col of options.columns) {
        const lines = Array.isArray(col.label) ? col.label : [col.label]
        if (lines.length > maxHeaderLines) maxHeaderLines = lines.length
        for (let li = 0; li < lines.length; li += 1) {
          const txt = lines[li]
          if (!txt) continue
          texts.push({
            text: txt,
            x: placedX(col, txt, fontSize),
            y: y - li * lineStep,
            fontSize,
          })
        }
      }
      y -= maxHeaderLines * lineStep + 8
    }

    for (const row of pageRowChunks[pageIdx]) {
      let maxLines = 1
      for (let c = 0; c < options.columns.length && c < row.length; c += 1) {
        const cell = row[c]
        const lines = Array.isArray(cell) ? cell : [cell]
        if (lines.length > maxLines) maxLines = lines.length
        for (let li = 0; li < lines.length; li += 1) {
          const txt = lines[li]
          if (!txt) continue
          texts.push({
            text: txt,
            x: placedX(options.columns[c], txt, fontSize),
            y: y - li * lineStep,
            fontSize,
          })
        }
      }
      y -= maxLines * lineStep + rowGap
    }

    if (pageIdx === totalPages - 1 && options.summaryRow) {
      y -= 4
      for (let c = 0; c < options.columns.length && c < options.summaryRow.length; c += 1) {
        const txt = options.summaryRow[c]
        if (!txt) continue
        texts.push({
          text: txt,
          x: placedX(options.columns[c], txt, fontSize),
          y,
          fontSize,
        })
      }
    }

    if (options.footerText) {
      texts.push({
        text: options.footerText,
        x: 36,
        y: Math.max(18, pageHeight * 0.04),
        fontSize: 8,
      })
    }

    if (showPageNumbers) {
      texts.push({
        text: `Trang ${pageIdx + 1}/${totalPages}`,
        x: pageWidth - 90,
        y: Math.max(12, pageHeight * 0.025),
        fontSize: 8,
      })
    }

    pages.push({ width: pageWidth, height: pageHeight, texts })
  }

  return buildSyntheticPdf(pages)
}

/**
 * Generates a scanned image-only PDF with raster image XObject `Do` operators and zero text.
 */
export function createScannedImageOnlyPdf(pageCount = 1): Uint8Array {
  const count = Math.max(1, pageCount)
  const pages: PdfPageSpec[] = []
  for (let i = 0; i < count; i += 1) {
    pages.push({
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      texts: [],
      includeImage: true,
    })
  }
  return buildSyntheticPdf(pages)
}

/**
 * Generates a minimal spec-valid encrypted PDF stub with a Standard `/Encrypt` dictionary
 * that reliably triggers `pdfjs-dist`'s `PasswordException`.
 */
export function createEncryptedPdfStub(): Uint8Array {
  const objects: PdfObjectEntry[] = [
    { id: 1, body: Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1") },
    { id: 2, body: Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "latin1") },
    {
      id: 3,
      body: Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>", "latin1"),
    },
    {
      id: 4,
      body: Buffer.from(
        "<< /Filter /Standard /V 1 /R 2 /O <" + "00".repeat(32) + "> /U <" + "11".repeat(32) + "> /P -4 >>",
        "latin1"
      ),
    },
  ]

  const idHex = "0123456789ABCDEF0123456789ABCDEF"
  return serializePdf(objects, 1, ` /Encrypt 4 0 R /ID [<${idHex}> <${idHex}>]`)
}
