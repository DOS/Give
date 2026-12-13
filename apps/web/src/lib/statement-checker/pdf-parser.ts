import { extractPdfTableGrid, type PdfPageText, type PdfTextFragment } from "./pdf-table-extractor"
import {
  MAX_PDF_PAGES,
  StatementCheckerError,
  type LocalStatementGridResult,
  type PdfExtractionProgress,
} from "./types"

/**
 * Lazy, zero-network browser-local PDF statement parser (DOS/Give#623).
 *
 * Strict invariants:
 * - Loaded ONLY via dynamic `await import("./pdf-parser")` when a user picks a `.pdf` file
 *   so `/kiem-tra-sao-ke` pays 0 bytes of `pdfjs-dist` on initial load.
 * - ZERO external CDN/network fetches: omits `cMapUrl`, `standardFontDataUrl`, `wasmUrl`,
 *   and `iccUrl`, and sets `useWorkerFetch: false`, `disableAutoFetch: true`,
 *   `disableStream: true`, `disableRange: true`, `useWasm: false`, `disableFontFace: true`,
 *   `useSystemFonts: false`, `enableXfa: false`, `isEvalSupported: false`.
 * - Browser uses a same-origin Turbopack Web Worker (`pdf.worker.min.mjs`); Vitest/Node
 *   uses the in-process `globalThis.pdfjsWorker` handler.
 */

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const // "%PDF-"
const PDF_MAGIC_SCAN_LIMIT = 1024
const IMAGE_OP_CHECK_PAGE_LIMIT = 3
const LOW_TEXT_PAGE_CHAR_THRESHOLD = 40

/**
 * Verifies the `%PDF-` magic header appears within the first 1,024 bytes of `bytes`
 * (PDF 1.4+ allows a small preamble before `%PDF-`).
 */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, PDF_MAGIC_SCAN_LIMIT)
  if (limit < PDF_MAGIC_BYTES.length) return false

  outer: for (let i = 0; i <= limit - PDF_MAGIC_BYTES.length; i += 1) {
    for (let j = 0; j < PDF_MAGIC_BYTES.length; j += 1) {
      if (bytes[i + j] !== PDF_MAGIC_BYTES[j]) continue outer
    }
    return true
  }
  return false
}

function isPasswordError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const name = (error as { name?: unknown }).name
  return name === "PasswordException"
}

function abortError(): StatementCheckerError {
  return new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp PDF.")
}

export interface ExtractPdfStatementOptions {
  signal?: AbortSignal
  onProgress?: (progress: PdfExtractionProgress) => void
}

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")

  if (typeof window !== "undefined" && typeof Worker !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString()
  } else {
    const globalRef = globalThis as Record<string, unknown>
    if (!globalRef.pdfjsWorker) {
      // @ts-expect-error pdfjs-dist does not ship TypeScript declarations for the worker entrypoint
      globalRef.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs")
    }
  }

  return pdfjs
}

/**
 * Extracts a tabular 2D statement grid from raw PDF bytes 100% locally in memory.
 */
export async function extractPdfStatementGrid(
  bytes: Uint8Array,
  options: ExtractPdfStatementOptions = {}
): Promise<LocalStatementGridResult> {
  const { signal, onProgress } = options

  if (signal?.aborted) {
    throw abortError()
  }

  if (!hasPdfMagicBytes(bytes)) {
    throw new StatementCheckerError(
      "UNSUPPORTED_FORMAT",
      "Tệp không phải định dạng PDF hợp lệ (thiếu chữ ký %PDF-). Vui lòng tải tệp sao kê PDF gốc từ ứng dụng ngân hàng rồi thử lại."
    )
  }

  const pdfjs = await loadPdfJs()

  if (signal?.aborted) {
    throw abortError()
  }

  const imageOpSet = new Set<number>(
    [
      pdfjs.OPS.paintImageXObject,
      pdfjs.OPS.paintInlineImageXObject,
      pdfjs.OPS.paintImageMaskXObject,
      pdfjs.OPS.paintImageXObjectRepeat,
      pdfjs.OPS.paintImageMaskXObjectGroup,
      pdfjs.OPS.paintInlineImageXObjectGroup,
      pdfjs.OPS.paintXObject,
    ].filter((op): op is number => typeof op === "number")
  )

  // Always pass a fresh Uint8Array copy so PDF.js worker buffer transfer cannot detach caller memory.
  const dataCopy = new Uint8Array(bytes)

  // Strict zero-network & anti-CVE configuration: intentionally omit cMapUrl, standardFontDataUrl,
  // wasmUrl, and iccUrl so PDF.js never attempts any outbound network fetch.
  const docInit: Record<string, unknown> = {
    data: dataCopy,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    disableWorkerRendering: true,
    enableXfa: false,
    verbosity: 0,
  }

  const loadingTask = pdfjs.getDocument(docInit as Parameters<typeof pdfjs.getDocument>[0])

  let aborted = false
  const handleAbort = () => {
    aborted = true
    void loadingTask.destroy().catch(() => undefined)
  }

  if (signal) {
    if (signal.aborted) {
      handleAbort()
      throw abortError()
    }
    signal.addEventListener("abort", handleAbort, { once: true })
  }

  try {
    const pdfDoc = await loadingTask.promise

    if (aborted || signal?.aborted) {
      throw abortError()
    }

    const totalPages = pdfDoc.numPages
    const processedPages = Math.min(totalPages, MAX_PDF_PAGES)
    const truncatedByPages = totalPages > MAX_PDF_PAGES
    const imageCheckLimit = Math.min(IMAGE_OP_CHECK_PAGE_LIMIT, processedPages)

    const pages: PdfPageText[] = []

    for (let pageNumber = 1; pageNumber <= processedPages; pageNumber += 1) {
      if (aborted || signal?.aborted) {
        throw abortError()
      }

      const page = await pdfDoc.getPage(pageNumber)
      try {
        const viewport = page.getViewport({ scale: 1 })
        const textContent = await page.getTextContent()

        if (aborted || signal?.aborted) {
          throw abortError()
        }

        const fragments: PdfTextFragment[] = []
        let pageChars = 0

        for (const rawItem of textContent.items) {
          if (!("str" in rawItem)) continue
          const str = rawItem.str
          if (!str) continue

          const trimmedNonSpace = str.replace(/\s+/g, "")
          pageChars += trimmedNonSpace.length

          const tx = rawItem.transform
          const x = typeof tx?.[4] === "number" && Number.isFinite(tx[4]) ? tx[4] : 0
          const y = typeof tx?.[5] === "number" && Number.isFinite(tx[5]) ? tx[5] : 0
          const width = typeof rawItem.width === "number" && Number.isFinite(rawItem.width) ? rawItem.width : 0
          const computedHeight =
            typeof rawItem.height === "number" && rawItem.height > 0
              ? rawItem.height
              : Math.hypot(Number(tx?.[2] ?? 0), Number(tx?.[3] ?? 0)) ||
                Math.hypot(Number(tx?.[0] ?? 0), Number(tx?.[1] ?? 0)) ||
                10

          fragments.push({
            str,
            x,
            y,
            width,
            height: computedHeight,
            hasEOL: Boolean(rawItem.hasEOL),
          })
        }

        // Only inspect operator list on the first few sparse pages so normal digital PDFs pay 0 overhead.
        let hasImageOperators = false
        if (pageNumber <= imageCheckLimit && pageChars < LOW_TEXT_PAGE_CHAR_THRESHOLD) {
          const opList = await page.getOperatorList()
          for (const fn of opList.fnArray) {
            if (imageOpSet.has(fn)) {
              hasImageOperators = true
              break
            }
          }
        }

        pages.push({
          pageNumber,
          width: viewport.width,
          height: viewport.height,
          items: fragments,
          hasImageOperators,
        })

        onProgress?.({ currentPage: pageNumber, totalPages: processedPages })
      } finally {
        page.cleanup()
      }
    }

    const extracted = extractPdfTableGrid(pages, {
      totalPages,
      truncatedByPages,
    })

    if (extracted.isLikelyScanned) {
      throw new StatementCheckerError(
        "PDF_SCANNED_NO_TEXT",
        "Tệp PDF này là bản scan hoặc ảnh chụp nên không có lớp chữ kỹ thuật số để đối soát số dư chính xác. Bạn có thể tải tệp PDF gốc hoặc Excel từ ứng dụng ngân hàng, hoặc dùng công cụ /kiem-tra-ai để quét ảnh chụp."
      )
    }

    return {
      grid: extracted.grid,
      truncatedByParser: extracted.truncatedByRows || extracted.truncatedByPages,
      pdfMeta: {
        totalPages: extracted.totalPages,
        processedPages: extracted.processedPages,
        truncatedByPages: extracted.truncatedByPages,
      },
    }
  } catch (error) {
    if (error instanceof StatementCheckerError) {
      throw error
    }
    if (aborted || signal?.aborted) {
      throw abortError()
    }
    if (isPasswordError(error) || error instanceof pdfjs.PasswordException) {
      throw new StatementCheckerError(
        "PDF_ENCRYPTED",
        "Tệp PDF sao kê này đang được bảo vệ bằng mật khẩu. Vui lòng mở khóa (bỏ mật khẩu) hoặc xuất bản PDF/Excel không mật khẩu từ ứng dụng ngân hàng rồi thử lại."
      )
    }
    throw new StatementCheckerError(
      "PARSE_FAILED",
      "Không thể đọc tệp sao kê PDF (.pdf) này trên trình duyệt. Vui lòng kiểm tra tệp không bị lỗi cấu trúc hoặc xuất lại tệp PDF/Excel gốc từ ngân hàng."
    )
  } finally {
    signal?.removeEventListener("abort", handleAbort)
    await loadingTask.destroy().catch(() => undefined)
  }
}
