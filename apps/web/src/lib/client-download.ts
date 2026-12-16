/**
 * Unified Firefox-safe Blob download & Web Share Level 2 image-sharing helpers
 * (DOS/Give#808).
 *
 * 100% client-safe, zero server/React/third-party imports:
 * - Appends a hidden `<a style="display: none">` to `document.body` before `.click()`,
 *   removes it cleanly in `finally`, and defers `URL.revokeObjectURL(url)` so downloads
 *   succeed reliably in Firefox as well as Safari and Chromium.
 * - Feature-detects Web Share Level 2 file sharing (`navigator.canShare({ files })` +
 *   `navigator.share({ files })`), treats `AbortError` user cancellation as a silent
 *   no-op, and falls back automatically to `triggerBlobDownload` when sharing is
 *   unavailable or fails with a non-abort error.
 */

export const OBJECT_URL_REVOKE_DELAY_MS = 10_000

const PNG_MAGIC_PROBE = new Uint8Array([137, 80, 78, 71])

export type ShareCapableNavigator = Pick<Navigator, "share" | "canShare">

export type ShareOrDownloadOutcome = "shared" | "downloaded" | "aborted"

export interface ShareOrDownloadOptions {
  filename: string
  title?: string
  text?: string
  /** When `true` (default), attempts Web Share Level 2 file sharing before falling back to download. */
  preferShare?: boolean
  /** Explicit MIME type override; defaults to `blob.type || "image/png"`. */
  mimeType?: string
  /** Optional `Navigator` injection for unit testing. */
  nav?: ShareCapableNavigator
  /** Delay in ms before revoking a fallback download Object URL (default 10s). */
  revokeDelayMs?: number
}

/** Normalizes a download/share filename by stripping path separators and leading/trailing dashes. */
export function sanitizeDownloadFilename(filename: string, fallback = "give-export.png"): string {
  const base = filename
    .trim()
    .replace(/[/\\]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return base || fallback
}

/** Normalizes a PNG download/share filename (strips path separators and guarantees `.png`). */
export function sanitizePngFilename(filename: string, fallback = "give-vietqr.png"): string {
  const base = sanitizeDownloadFilename(filename, "")
  if (!base) return fallback
  return /\.png$/i.test(base) ? base : `${base}.png`
}

/** Wraps a `Blob` into a `File` with a sanitized filename and explicit MIME type. */
export function createShareableFile(blob: Blob, filename: string, mimeType?: string): File {
  const resolvedType = mimeType || blob.type || "image/png"
  const safeName =
    resolvedType === "image/png"
      ? sanitizePngFilename(filename, "give-export.png")
      : sanitizeDownloadFilename(filename, "give-export")
  return new File([blob], safeName, { type: resolvedType })
}

/** Returns `true` when the user dismissed the native OS share sheet (`AbortError`). */
export function isShareAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  return "name" in error && (error as { name?: unknown }).name === "AbortError"
}

/**
 * Feature-detects Web Share Level 2 image file sharing (`navigator.canShare({ files })` +
 * `navigator.share`), enabling 1-tap native image sharing / photo-library saving on
 * iOS Safari and Android browsers without User-Agent sniffing.
 */
export function canShareImageFiles(
  nav?: ShareCapableNavigator,
  filename = "give-share.png",
  mimeType = "image/png"
): boolean {
  const resolvedNav = arguments.length === 0 ? (typeof navigator !== "undefined" ? navigator : undefined) : nav
  if (
    !resolvedNav ||
    typeof resolvedNav.share !== "function" ||
    typeof resolvedNav.canShare !== "function" ||
    typeof File === "undefined"
  ) {
    return false
  }
  try {
    const safeName =
      mimeType === "image/png" ? sanitizePngFilename(filename, "give-share.png") : sanitizeDownloadFilename(filename)
    const probe = new File([PNG_MAGIC_PROBE], safeName, { type: mimeType })
    return resolvedNav.canShare({ files: [probe] }) === true
  } catch {
    return false
  }
}

let cachedShareFn: unknown = undefined
let cachedCanShareFn: unknown = undefined
let cachedCanShareResult = false

/** No-op subscribe function for `useSyncExternalStore` Web Share capability checks. */
export const subscribeCanShareNoop = () => () => {}

/** SSR / hydration snapshot for `useSyncExternalStore` (always `false` to prevent hydration mismatch). */
export const getServerCanShareSnapshot = () => false

/** Cached client snapshot of `canShareImageFiles()` for `useSyncExternalStore`. */
export function getCanShareImageFilesSnapshot(): boolean {
  if (typeof navigator === "undefined") return false
  if (navigator.share === cachedShareFn && navigator.canShare === cachedCanShareFn) {
    return cachedCanShareResult
  }
  cachedShareFn = navigator.share
  cachedCanShareFn = navigator.canShare
  cachedCanShareResult = canShareImageFiles(navigator)
  return cachedCanShareResult
}

/**
 * Triggers a Firefox-safe client-side file download from a `Blob`:
 * appends a hidden `<a>` (`style.display = "none"`) to `document.body`, triggers `.click()`,
 * removes the element cleanly in `finally`, and defers `URL.revokeObjectURL(url)`.
 */
export function triggerBlobDownload(blob: Blob, filename: string, options?: { revokeDelayMs?: number }): void {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return
  }
  const safeFilename = sanitizeDownloadFilename(filename)
  const revokeDelayMs = options?.revokeDelayMs ?? OBJECT_URL_REVOKE_DELAY_MS
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = safeFilename
  link.rel = "noopener"
  link.style.display = "none"
  try {
    document.body?.append(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url)
      }
    }, revokeDelayMs)
  }
}

function tryCanSharePayload(nav: ShareCapableNavigator, payload: ShareData): boolean {
  try {
    return nav.canShare(payload) === true
  } catch {
    return false
  }
}

/**
 * Shares `blob` natively via Web Share Level 2 (`navigator.share({ files })`) when
 * `preferShare` is enabled (default `true`) and supported, or downloads it via
 * Firefox-safe `triggerBlobDownload`.
 *
 * - Dismissing the native OS share sheet (`AbortError`) resolves `"aborted"` silently
 *   without triggering a duplicate file download.
 * - Any other share failure (e.g. expired user activation) falls back automatically
 *   to `triggerBlobDownload` and resolves `"downloaded"`.
 */
export async function shareOrDownloadFile(
  blob: Blob,
  options: ShareOrDownloadOptions
): Promise<ShareOrDownloadOutcome> {
  const { filename, title, text, preferShare = true, mimeType, revokeDelayMs } = options
  const resolvedType = mimeType || blob.type || "image/png"
  const safeFilename =
    resolvedType === "image/png"
      ? sanitizePngFilename(filename, "give-export.png")
      : sanitizeDownloadFilename(filename, "give-export")

  const nav = "nav" in options ? options.nav : typeof navigator !== "undefined" ? navigator : undefined

  if (
    preferShare &&
    nav &&
    typeof nav.share === "function" &&
    typeof nav.canShare === "function" &&
    typeof File !== "undefined"
  ) {
    const file = createShareableFile(blob, safeFilename, resolvedType)
    const filesOnlyPayload: ShareData = { files: [file] }
    let sharePayload: ShareData | null = null

    if (title || text) {
      const metadataPayload: ShareData = { files: [file] }
      if (title) metadataPayload.title = title
      if (text) metadataPayload.text = text
      if (tryCanSharePayload(nav, metadataPayload)) {
        sharePayload = metadataPayload
      }
    }

    if (!sharePayload && tryCanSharePayload(nav, filesOnlyPayload)) {
      sharePayload = filesOnlyPayload
    }

    if (sharePayload) {
      try {
        await nav.share(sharePayload)
        return "shared"
      } catch (error) {
        if (isShareAbortError(error)) {
          return "aborted"
        }
      }
    }
  }

  triggerBlobDownload(blob, safeFilename, { revokeDelayMs })
  return "downloaded"
}
