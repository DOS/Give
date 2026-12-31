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
import { isValidCategorySlug, sanitizeCategoryEmbedTitle } from "@/lib/category-embed"
import type { CategoryBenchmark } from "@/lib/category-hubs"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "@/lib/give-share-origin"

const noSubscribe = () => () => {}

export const CATEGORY_SHARE_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / FB)"
export const CATEGORY_SHARE_IDLE_NOTE = "Tạo cục bộ trên trình duyệt · 0 tải lên máy chủ"

export interface CategoryCauseCardLazyModules {
  readonly buildCategoryCauseCardModel: typeof import("@/lib/category-cause-card").buildCategoryCauseCardModel
  readonly renderCategoryCauseCardCanvas: typeof import("@/lib/category-cause-card").renderCategoryCauseCardCanvas
  readonly waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
  readonly shareOrDownloadCanvasPng: typeof import("@/lib/canvas-cards").shareOrDownloadCanvasPng
}

async function defaultLoadCategoryCauseCardModules(): Promise<CategoryCauseCardLazyModules> {
  const [cardMod, canvasMod] = await Promise.all([import("@/lib/category-cause-card"), import("@/lib/canvas-cards")])
  return {
    buildCategoryCauseCardModel: cardMod.buildCategoryCauseCardModel,
    renderCategoryCauseCardCanvas: cardMod.renderCategoryCauseCardCanvas,
    waitForCanvasFonts: canvasMod.waitForCanvasFonts,
    shareOrDownloadCanvasPng: canvasMod.shareOrDownloadCanvasPng,
  }
}

export interface CategoryShareKitProps {
  readonly slug: string
  readonly categoryName: string
  readonly benchmark: CategoryBenchmark | null
  readonly isTruncated: boolean
  readonly ledgerLimit: number | null
  readonly generatedAt?: string | null
  readonly origin?: string
  /** Server-rendered Decree-13-safe caption so initial bundle never loads canvas helpers. */
  readonly initialCaption?: string
  /** Server-rendered honest scope caveats shown outside InfoTip when expanded. */
  readonly initialCaveatLines?: readonly string[]
  /** When true, the card fell back to the canonical guard card and keeps `https://give.vn`. */
  readonly isGuarded?: boolean
  readonly className?: string
  /** Optional lazy module loader for deterministic unit testing of chunk-failure recovery. */
  readonly loadModules?: () => Promise<CategoryCauseCardLazyModules>
}

const SAFE_CATEGORY_FALLBACK_NAME = "Danh mục gây quỹ"
const CLIENT_FORBIDDEN_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|96\/2015|thuế\s*TNDN|thue\s*TNDN|\bCIT\b|(?:^|[^\p{L}\p{N}])khấu\s*trừ(?![\p{L}\p{N}])(?:\s+thuế(?![\p{L}\p{N}]))?|(?:^|[^\p{L}\p{N}])khau\s*tru(?![\p{L}\p{N}])(?:\s+thue(?![\p{L}\p{N}]))?|giảm\s*thuế|giam\s*thue|miễn\s*thuế|mien\s*thue|hoàn\s*thuế|hoan\s*thue|tiết kiệm\s*thuế|tiet kiem\s*thue|ưu\s*đãi\s*thuế|uu\s*dai\s*thue/iu
const CLIENT_FORBIDDEN_JARGON_RE =
  /\b(?:DOSafe|NAPAS\d*|Tingee|Supabase|Vercel|Postgres|webhook)\b|DOS\s*Claw|gemini-|bốn mắt|bon mat|Đăng nhập bằng DOS\.Me|Dang nhap bang DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i
const CLIENT_FORBIDDEN_ACRONYM_RE = /\b(?:RAM|BIN|AER|PII|PKCE)\b/
const ACCENTED_RENT_TERM_RE = /(^|[^\p{L}\p{N}\p{M}])thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/giu
const ACCENTED_FACE_TERM_RE = /(^|[^\p{L}\p{N}\p{M}])mặt(?![\p{L}\p{N}\p{M}])/giu

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function sanitizeClientCategoryName(raw: string): string {
  const scrubbed = sanitizeCategoryEmbedTitle(raw, SAFE_CATEGORY_FALLBACK_NAME)
  const nfkc = scrubbed.normalize("NFKC").normalize("NFC").replace(/\s+/g, " ")
  const foldedForTax = foldAsciiForGuard(nfkc.replace(ACCENTED_RENT_TERM_RE, "$1_rent_"))
  const foldedForJargon = foldAsciiForGuard(nfkc.replace(ACCENTED_FACE_TERM_RE, "$1_face_"))
  if (
    scrubbed.includes("\u2014") ||
    CLIENT_FORBIDDEN_TAX_RE.test(scrubbed) ||
    CLIENT_FORBIDDEN_TAX_RE.test(nfkc) ||
    CLIENT_FORBIDDEN_TAX_RE.test(foldedForTax) ||
    CLIENT_FORBIDDEN_JARGON_RE.test(scrubbed) ||
    CLIENT_FORBIDDEN_JARGON_RE.test(nfkc) ||
    CLIENT_FORBIDDEN_JARGON_RE.test(foldedForJargon) ||
    CLIENT_FORBIDDEN_ACRONYM_RE.test(scrubbed) ||
    CLIENT_FORBIDDEN_ACRONYM_RE.test(nfkc)
  ) {
    return SAFE_CATEGORY_FALLBACK_NAME
  }
  return scrubbed
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function replaceCanonicalOrigin(text: string, safeOrigin: string, slug: string): string {
  const canonicalUrl = `${CANONICAL_GIVE_SHARE_ORIGIN}/danh-muc/${encodeURIComponent(slug)}`
  const resolvedUrl = `${safeOrigin}/danh-muc/${encodeURIComponent(slug)}`
  if (canonicalUrl === resolvedUrl) return text
  const boundaryRe = new RegExp(`${escapeRegExp(canonicalUrl)}(?=$|[\\s.,;:!?)]|/)`, "g")
  return text.replace(boundaryRe, resolvedUrl)
}

/**
 * Collapsible 1-click Cause Hub Share Kit & 1080x1080 PNG Category Benchmark
 * Card mounted on `/danh-muc/[slug]` (Give v117E, DOS/Give#1571).
 *
 * Security, accessibility & progressive-disclosure invariants:
 * - Client-safe imports only; lazily imports `category-cause-card` and
 *   `canvas-cards` solely when the user clicks the PNG export button.
 * - Explicit `typeof document === "undefined"` guard before canvas creation.
 * - Native `<details>` with `<summary>` carrying `min-h-11` and
 *   `focus-visible:outline-primary`, zero nested headings or controls, and
 *   zero nested `.card` styling.
 * - Consumes already-fetched `benchmark` & `ledger` props (zero extra DB queries,
 *   zero network requests on export, 0 VND AI spend).
 * - Secondary `CopyButton` + secondary PNG button with `min-h-11`, `aria-busy`,
 *   `role="status"` / `aria-live="polite"`, `busyRef` + `mountedRef` guards,
 *   Web Share Level 2 + Firefox-safe download, GA4 `share_click`, and `print:hidden`.
 */
export function CategoryShareKit({
  slug,
  categoryName,
  benchmark,
  isTruncated,
  ledgerLimit,
  generatedAt,
  origin: configuredOrigin,
  initialCaption,
  initialCaveatLines,
  isGuarded = false,
  className,
  loadModules = defaultLoadCategoryCauseCardModules,
}: CategoryShareKitProps) {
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

  if (!isValidCategorySlug(slug)) return null

  const safeOrigin = sanitizeGiveShareOrigin(resolveDisplayOrigin(configuredOrigin, browserOrigin))
  const safeCategoryName = sanitizeClientCategoryName(categoryName)
  const fallbackUrl = `${isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin}/danh-muc/${encodeURIComponent(slug)}`
  const caption = initialCaption
    ? isGuarded
      ? initialCaption
      : replaceCanonicalOrigin(initialCaption, safeOrigin, slug)
    : `Theo dõi danh mục ${safeCategoryName} trên Give.vn: 0% phí nền tảng, Give không giữ tiền.\nXem chi tiết: ${fallbackUrl}`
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

      const model = modules.buildCategoryCauseCardModel({
        slug,
        categoryName: safeCategoryName,
        benchmark,
        isTruncated,
        ledgerLimit,
        generatedAt,
        origin: isGuarded ? CANONICAL_GIVE_SHARE_ORIGIN : safeOrigin,
        forceGuard: isGuarded,
      })
      if (!model) {
        if (!mountedRef.current) return
        setStatusMessage("Không tạo được thẻ ảnh PNG cho danh mục này. Bạn có thể chép nội dung chia sẻ bên trên.")
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = modules.renderCategoryCauseCardCanvas(canvas, model)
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
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh danh mục PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh danh mục PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh danh mục PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ ảnh danh mục PNG", tone: "success" })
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
    <details data-category-share-kit="" className={clsx("group/category-share min-w-0 print:hidden", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-2">
          <ShareIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
          <span>Chia sẻ danh mục {safeCategoryName} (Caption &amp; thẻ ảnh PNG)</span>
        </span>
        <ChevronDownIcon
          width={16}
          height={16}
          className="shrink-0 text-muted transition-transform duration-150 group-open/category-share:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="mt-3 max-w-[640px] space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <p className="max-w-[68ch] min-w-0 text-sm text-muted">
            Sao chép đoạn giới thiệu ngắn hoặc tải thẻ ảnh PNG 1080×1080 để đăng lên nhóm cộng đồng, Zalo hoặc Facebook.
          </p>
          <InfoTip
            id={infoTipId}
            label={`Giải thích nguồn số liệu và quyền riêng tư của bộ chia sẻ danh mục ${safeCategoryName}`}
            className="mt-0.5 shrink-0"
          >
            Thẻ ảnh và nội dung chia sẻ chỉ tổng hợp số liệu sao kê công khai theo Nghị định 93/2021, được tạo hoàn toàn
            trên trình duyệt của bạn, không tải dữ liệu lên máy chủ và không chứa thông tin cá nhân theo Nghị định
            13/2023.
          </InfoTip>
        </div>

        {caveatLines.length > 0 && (
          <ul data-category-share-caveats="" className="space-y-1 rounded bg-surface px-3 py-2 text-sm text-warning">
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
            rows={5}
            value={caption}
            onFocus={(event) => event.currentTarget.select()}
            data-category-share-caption=""
            className="field text-base"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <CopyButton
            value={caption}
            label="Sao chép nội dung"
            name={`nội dung chia sẻ danh mục ${safeCategoryName}`}
            toastLabel={`nội dung chia sẻ danh mục ${safeCategoryName}`}
            data-share-action="category-cause-caption"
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
            data-export-category-cause-card=""
            className="min-h-11 max-sm:w-full print:hidden"
          >
            <ImageIcon width={18} height={18} className="shrink-0" />
            <span>{isExporting ? "Đang tạo thẻ ảnh…" : CATEGORY_SHARE_EXPORT_BUTTON_LABEL}</span>
          </Button>
        </div>

        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-category-cause-card-status=""
          className="min-h-5 text-sm leading-5 break-words text-muted"
        >
          {statusMessage || CATEGORY_SHARE_IDLE_NOTE}
        </p>
      </div>
    </details>
  )
}
