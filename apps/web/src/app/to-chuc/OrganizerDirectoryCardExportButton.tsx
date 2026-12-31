"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import type { OrganizerDirectoryCardSeed } from "@/lib/organizer-directory-card-canvas"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export const ORGANIZER_DIRECTORY_CARD_EXPORT_LABEL = "Tải thẻ ảnh PNG"
export const ORGANIZER_DIRECTORY_CARD_COPY_LABEL = "Chép caption"
export const ORGANIZER_DIRECTORY_CARD_IDLE_NOTE = "Tạo cục bộ trên trình duyệt · 0 tải lên máy chủ"

const DIRECTORY_PATH = "/to-chuc"

export interface OrganizerDirectoryCardLazyModules {
  readonly buildOrganizerDirectoryCardModel: typeof import("@/lib/organizer-directory-card-canvas").buildOrganizerDirectoryCardModel
  readonly renderOrganizerDirectoryCardCanvas: typeof import("@/lib/organizer-directory-card-canvas").renderOrganizerDirectoryCardCanvas
  readonly waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
  readonly shareOrDownloadCanvasPng: typeof import("@/lib/canvas-cards").shareOrDownloadCanvasPng
}

async function defaultLoadOrganizerDirectoryCardModules(): Promise<OrganizerDirectoryCardLazyModules> {
  const [cardMod, canvasMod] = await Promise.all([
    import("@/lib/organizer-directory-card-canvas"),
    import("@/lib/canvas-cards"),
  ])
  return {
    buildOrganizerDirectoryCardModel: cardMod.buildOrganizerDirectoryCardModel,
    renderOrganizerDirectoryCardCanvas: cardMod.renderOrganizerDirectoryCardCanvas,
    waitForCanvasFonts: canvasMod.waitForCanvasFonts,
    shareOrDownloadCanvasPng: canvasMod.shareOrDownloadCanvasPng,
  }
}

export interface OrganizerDirectoryCardExportButtonProps {
  /** Constant-size, JSON-safe, Decree-13-scrubbed seed serialized from `/to-chuc`. */
  readonly seed: OrganizerDirectoryCardSeed | null
  /** Optional configured site origin from SSR (`siteOrigin()`). */
  readonly origin?: string
  /** Server-rendered Decree-13-safe share caption containing `give.vn/to-chuc`. */
  readonly initialCaption?: string
  /** When true, the card fell back to the canonical guard card and keeps `https://give.vn/to-chuc`. */
  readonly isGuarded?: boolean
  readonly className?: string
  /** Optional lazy module loader for deterministic unit testing of chunk-failure recovery. */
  readonly loadModules?: () => Promise<OrganizerDirectoryCardLazyModules>
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function replaceCanonicalOrigin(text: string, safeOrigin: string): string {
  const canonicalUrl = `${CANONICAL_GIVE_SHARE_ORIGIN}${DIRECTORY_PATH}`
  const resolvedUrl = `${safeOrigin}${DIRECTORY_PATH}`
  if (canonicalUrl === resolvedUrl) return text
  const boundaryRe = new RegExp(`${escapeRegExp(canonicalUrl)}(?=$|[\\s.,;:!?)]|/)`, "g")
  return text.replace(boundaryRe, resolvedUrl)
}

/**
 * 1-click browser-local 1080x1080 PNG Organizer Directory Benchmark Card export
 * & share-caption copy button mounted in the `/to-chuc` download/embed bar
 * (Give v122E, DOS/Give#1627).
 *
 * Security & accessibility invariants:
 * - Client-safe imports only; lazily imports `organizer-directory-card-canvas`
 *   and `canvas-cards` solely when the user clicks the PNG export button.
 * - Explicit `typeof document === "undefined"` guards both pre-await and
 *   post-await before canvas creation.
 * - `busyRef` + `mountedRef` guards against double-clicks and unmounts mid-export.
 * - `min-h-11` tap targets, `print:hidden`, `aria-busy`, `role="status"` /
 *   `aria-live="polite"`, semantic tokens only, zero U+2014 em-dashes, and
 *   zero network requests on export (0 VND AI spend).
 */
export function OrganizerDirectoryCardExportButton({
  seed,
  origin: configuredOrigin,
  initialCaption,
  isGuarded = false,
  className,
  loadModules = defaultLoadOrganizerDirectoryCardModules,
}: OrganizerDirectoryCardExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const busyRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const safeOrigin = sanitizeGiveShareOrigin(resolveDisplayOrigin(configuredOrigin, browserOrigin))
  const fallbackUrl = `${isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin}${DIRECTORY_PATH}`
  const caption = initialCaption
    ? isGuarded
      ? initialCaption
      : replaceCanonicalOrigin(initialCaption, safeOrigin)
    : `Danh bạ người tổ chức minh bạch trên Give.vn: 0% phí nền tảng, Give không giữ tiền.\nXem chi tiết: ${fallbackUrl}`

  async function handleExportCard() {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
      return
    }

    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const modules = await loadModules()
      if (!mountedRef.current) return

      await modules.waitForCanvasFonts()
      if (!mountedRef.current) return

      const model = modules.buildOrganizerDirectoryCardModel({
        snapshot: seed,
        origin: isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin,
        forceGuard: isGuarded,
      })

      if (typeof document === "undefined") {
        if (!mountedRef.current) return
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = modules.renderOrganizerDirectoryCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        setStatusMessage("Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể sao chép caption chia sẻ.")
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const outcome = await modules.shareOrDownloadCanvasPng(canvas, {
        filename: model.filename,
        title: model.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh danh bạ PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh danh bạ PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh danh bạ PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ ảnh danh bạ PNG", tone: "success" })
      } else if (outcome === null) {
        setStatusMessage("Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể sao chép caption chia sẻ.")
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      setStatusMessage("Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc sao chép caption chia sẻ.")
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setIsExporting(false)
      }
    }
  }

  return (
    <div data-organizer-directory-card-export="" className={cn("flex min-w-0 flex-col gap-1 print:hidden", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => void handleExportCard()}
          disabled={isExporting}
          aria-busy={isExporting}
          data-export-organizer-directory-card=""
          className="min-h-11 whitespace-nowrap print:hidden"
        >
          <ImageIcon width={16} height={16} className="shrink-0" />
          <span>{isExporting ? "Đang tạo ảnh…" : ORGANIZER_DIRECTORY_CARD_EXPORT_LABEL}</span>
        </Button>
        <CopyButton
          value={caption}
          label={ORGANIZER_DIRECTORY_CARD_COPY_LABEL}
          name="caption chia sẻ danh bạ người tổ chức"
          toastLabel="caption chia sẻ danh bạ người tổ chức"
          data-share-action="organizer-directory-caption"
          className="min-h-11 whitespace-nowrap print:hidden"
          onCopy={() => {
            recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
            setStatusMessage("Đã sao chép caption chia sẻ (give.vn/to-chuc).")
          }}
        />
      </div>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-organizer-directory-card-status=""
        className={cn("min-h-5 text-sm leading-5 break-words text-muted", !statusMessage && "sr-only")}
      >
        {statusMessage || ORGANIZER_DIRECTORY_CARD_IDLE_NOTE}
      </p>
    </div>
  )
}
