"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Button } from "@/components/ui/Button"
import { ChevronDownIcon, ImageIcon, ShareIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import type { CampaignType } from "@/lib/campaigns"
import type { CategoryHubsOverview, CategoryHubSummary } from "@/lib/category-hubs"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "@/lib/give-share-origin"

const noSubscribe = () => () => {}

export const CATEGORIES_INDEX_SHARE_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / FB)"
export const CATEGORIES_INDEX_SHARE_IDLE_NOTE = "Tạo cục bộ trên trình duyệt · 0 tải lên máy chủ"

export interface CategoriesIndexShareLazyModules {
  readonly buildCategoriesIndexCardModel: typeof import("@/lib/categories-index-share").buildCategoriesIndexCardModel
  readonly renderCategoriesIndexCardCanvas: typeof import("@/lib/categories-index-share").renderCategoriesIndexCardCanvas
  readonly waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
  readonly shareOrDownloadCanvasPng: typeof import("@/lib/canvas-cards").shareOrDownloadCanvasPng
}

async function defaultLoadCategoriesIndexShareModules(): Promise<CategoriesIndexShareLazyModules> {
  const [cardMod, canvasMod] = await Promise.all([import("@/lib/categories-index-share"), import("@/lib/canvas-cards")])
  return {
    buildCategoriesIndexCardModel: cardMod.buildCategoriesIndexCardModel,
    renderCategoriesIndexCardCanvas: cardMod.renderCategoriesIndexCardCanvas,
    waitForCanvasFonts: canvasMod.waitForCanvasFonts,
    shareOrDownloadCanvasPng: canvasMod.shareOrDownloadCanvasPng,
  }
}

export interface CategoriesBenchmarkShareKitProps {
  readonly overview: CategoryHubsOverview | null
  readonly summaries: readonly CategoryHubSummary[]
  readonly typeFilter?: CampaignType | null
  readonly origin?: string
  /** Server-rendered Decree-13-safe caption so initial bundle never loads canvas helpers. */
  readonly initialCaption?: string
  /** Server-rendered honest scope caveats shown outside InfoTip when expanded. */
  readonly initialCaveatLines?: readonly string[]
  /** When true, the card fell back to the canonical guard card and keeps `https://give.vn`. */
  readonly isGuarded?: boolean
  readonly className?: string
  /** Optional lazy module loader for deterministic unit testing of chunk-failure recovery. */
  readonly loadModules?: () => Promise<CategoriesIndexShareLazyModules>
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function buildScopePath(typeFilter: CampaignType | null | undefined): string {
  if (typeFilter === "give") return "/danh-muc?type=give"
  if (typeFilter === "back") return "/danh-muc?type=back"
  return "/danh-muc"
}

function replaceCanonicalOrigin(text: string, safeOrigin: string, typeFilter: CampaignType | null | undefined): string {
  const scopePath = buildScopePath(typeFilter)
  const canonicalUrl = `${CANONICAL_GIVE_SHARE_ORIGIN}${scopePath}`
  const resolvedUrl = `${safeOrigin}${scopePath}`
  if (canonicalUrl === resolvedUrl) return text
  const boundaryRe = new RegExp(`${escapeRegExp(canonicalUrl)}(?=$|[\\s.,;:!?)]|/)`, "g")
  return text.replace(boundaryRe, resolvedUrl)
}

/**
 * Collapsible 1-click Cross-Cause Benchmark Share Kit & 1080x1080 PNG Export
 * mounted on `/danh-muc` (Give v120E, DOS/Give#1604).
 *
 * Security, accessibility & progressive-disclosure invariants:
 * - Client-safe imports only; lazily imports `categories-index-share` and
 *   `canvas-cards` solely when the user clicks the PNG export button.
 * - Explicit `typeof document === "undefined"` guards both pre-await and
 *   post-await before canvas creation.
 * - Native `<details>` with `<summary>` carrying `min-h-11` and
 *   `focus-visible:outline-primary`, zero nested headings or controls, and
 *   zero nested `.card` styling.
 * - Consumes already-fetched `overview` & `summaries` props (zero extra DB
 *   queries, zero network requests on export, 0 VND AI spend).
 * - Secondary `CopyButton` + secondary PNG button with `min-h-11`, `aria-busy`,
 *   `role="status"` / `aria-live="polite"`, `busyRef` + `mountedRef` guards,
 *   Web Share Level 2 + Firefox-safe download, GA4 `share_click`, and `print:hidden`.
 */
export function CategoriesBenchmarkShareKit({
  overview,
  summaries,
  typeFilter = null,
  origin: configuredOrigin,
  initialCaption,
  initialCaveatLines,
  isGuarded = false,
  className,
  loadModules = defaultLoadCategoriesIndexShareModules,
}: CategoriesBenchmarkShareKitProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const captionId = useId()
  const infoTipId = useId()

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
  const scopePath = buildScopePath(typeFilter)
  const fallbackUrl = `${isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin}${scopePath}`
  const caption = initialCaption
    ? isGuarded
      ? initialCaption
      : replaceCanonicalOrigin(initialCaption, safeOrigin, typeFilter)
    : `Chỉ số minh bạch theo lĩnh vực trên Give.vn: 0% phí nền tảng, Give không giữ tiền.\nXem chi tiết: ${fallbackUrl}`
  const caveatLines = initialCaveatLines ?? []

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

      const model = modules.buildCategoriesIndexCardModel({
        overview,
        summaries,
        typeFilter,
        origin: isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin,
        forceGuard: isGuarded,
      })

      if (typeof document === "undefined") {
        if (!mountedRef.current) return
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = modules.renderCategoriesIndexCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        setStatusMessage("Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể chép nội dung chia sẻ bên trên.")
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
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh tổng quan PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh tổng quan PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh tổng quan PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ ảnh tổng quan PNG", tone: "success" })
      } else if (outcome === null) {
        setStatusMessage("Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể chép nội dung chia sẻ bên trên.")
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      setStatusMessage("Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc chép nội dung chia sẻ bên trên.")
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setIsExporting(false)
      }
    }
  }

  return (
    <details
      data-categories-index-share-kit=""
      className={clsx("group/categories-share min-w-0 print:hidden", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-2">
          <ShareIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
          <span>Chia sẻ chỉ số minh bạch theo lĩnh vực (Caption &amp; thẻ ảnh PNG)</span>
        </span>
        <ChevronDownIcon
          width={16}
          height={16}
          className="shrink-0 text-muted transition-transform duration-150 group-open/categories-share:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="mt-3 max-w-[640px] space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <p className="max-w-[68ch] min-w-0 text-sm text-muted">
            Sao chép bản tóm tắt ngắn hoặc tải thẻ ảnh PNG 1080×1080 để gửi báo chí, đối tác cộng đồng, Zalo hoặc
            Facebook.
          </p>
          <InfoTip
            id={infoTipId}
            label="Giải thích nguồn số liệu và quyền riêng tư của bộ chia sẻ tổng quan danh mục"
            className="mt-0.5 shrink-0"
          >
            Thẻ ảnh và nội dung chia sẻ chỉ tổng hợp số liệu sao kê công khai theo Nghị định 93/2021, được tạo hoàn toàn
            trên trình duyệt của bạn, không tải dữ liệu lên máy chủ và không chứa thông tin cá nhân theo Nghị định
            13/2023.
          </InfoTip>
        </div>

        {caveatLines.length > 0 && (
          <ul
            data-categories-index-share-caveats=""
            className="space-y-1 rounded bg-surface px-3 py-2 text-sm text-warning"
          >
            {caveatLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}

        <div>
          <label htmlFor={captionId} className="label">
            Nội dung chia sẻ (Zalo / Facebook)
          </label>
          <textarea
            id={captionId}
            readOnly
            rows={6}
            value={caption}
            onFocus={(event) => event.currentTarget.select()}
            data-categories-index-share-caption=""
            className="field text-base"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <CopyButton
            value={caption}
            label="Sao chép nội dung"
            name="tóm tắt chỉ số minh bạch theo lĩnh vực"
            toastLabel="tóm tắt chỉ số minh bạch theo lĩnh vực"
            data-share-action="categories-index-caption"
            className="min-h-11 max-sm:w-full print:hidden"
            onCopy={() => {
              recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
            }}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleExportCard()}
            disabled={isExporting}
            aria-busy={isExporting}
            data-export-categories-index-card=""
            className="min-h-11 max-sm:w-full print:hidden"
          >
            <ImageIcon width={18} height={18} className="shrink-0" />
            <span>{isExporting ? "Đang tạo thẻ ảnh…" : CATEGORIES_INDEX_SHARE_EXPORT_BUTTON_LABEL}</span>
          </Button>
        </div>

        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-categories-index-card-status=""
          className="min-h-5 text-sm leading-5 break-words text-muted"
        >
          {statusMessage || CATEGORIES_INDEX_SHARE_IDLE_NOTE}
        </p>
      </div>
    </details>
  )
}
