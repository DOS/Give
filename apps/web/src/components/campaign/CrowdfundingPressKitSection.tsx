"use client"

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { DownloadIcon, ShareIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { triggerBlobDownload } from "@/lib/client-download"
import {
  buildCrowdfundingPressKit,
  buildCrowdfundingPressKitBundle,
  type CrowdfundingPressKitChannelId,
  type CrowdfundingPressKitExportFormat,
  type CrowdfundingPressKitInput,
} from "@/lib/crowdfunding-press-kit"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export interface CrowdfundingPressKitSectionProps {
  input: Omit<CrowdfundingPressKitInput, "now">
  /** Optional ISO timestamp override for deterministic SSR / unit tests. */
  nowIso?: string
  /** Heading level matching surrounding document outline (`h3` in workbench, `h2` in standalone demo section). */
  headingLevel?: "h2" | "h3"
  /** `"workbench"` for `/quan-ly/chien-dich/[id]#lan-toa`, `"demo"` for `/trai-nghiem/[slug]` read-only preview. */
  variant?: "workbench" | "demo"
  /** Optional className on the outer container. */
  className?: string
}

/**
 * Progressive-disclosure Creator Press Kit & Vietnam Community Pitch Generator
 * (`Give v142F`, `DOS/Give#1853`).
 *
 * Design, accessibility & safety invariants:
 * - Collapsed `<details>` by default (`content-first-noise-reduction`) so
 *   both the organizer workbench and `/trai-nghiem/[slug]` stay scannable with
 *   zero text walls and keep initial tab counts clean.
 * - Semantic tokens only, zero `.btn-primary`, zero `.card .card`, zero
 *   `rounded-full`, zero U+2014 em-dashes, zero lookbehind regexes.
 * - `0 đồng` AI, 100% browser-local copy + `.md`/`.txt` Blob download via
 *   Firefox-safe `triggerBlobDownload()`, Decree 13 zero-PII verified.
 */
export function CrowdfundingPressKitSection({
  input,
  nowIso,
  headingLevel = "h3",
  variant = "workbench",
  className,
}: CrowdfundingPressKitSectionProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [pickedChannel, setPickedChannel] = useState<{
    scopeKey: string
    channelId: CrowdfundingPressKitChannelId
  } | null>(null)
  const [downloadFeedback, setDownloadFeedback] = useState<{
    scopeKey: string
    message: string
  } | null>(null)

  const detailsRef = useRef<HTMLDetailsElement | null>(null)
  const rawId = useId()
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "")

  useEffect(() => {
    if (detailsRef.current?.open) {
      setIsOpen(true)
    }
  }, [])

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const parsedNow = useMemo(() => {
    const candidate = nowIso ? new Date(nowIso) : new Date()
    return Number.isNaN(candidate.getTime()) ? new Date() : candidate
  }, [nowIso])

  const effectiveOrigin = useMemo(
    () => resolveDisplayOrigin(input.origin ?? undefined, browserOrigin),
    [browserOrigin, input.origin]
  )

  const model = useMemo(
    () =>
      buildCrowdfundingPressKit({
        ...input,
        origin: effectiveOrigin,
        now: parsedNow,
      }),
    [effectiveOrigin, input, parsedNow]
  )

  if (!model) return null

  const scopeKey = `${input.slug}:${input.status}:${input.isDemo === true ? "demo" : "live"}`
  const activeChannelId: CrowdfundingPressKitChannelId =
    pickedChannel && pickedChannel.scopeKey === scopeKey ? pickedChannel.channelId : model.defaultChannel

  const activeDownloadStatus =
    downloadFeedback && downloadFeedback.scopeKey === scopeKey ? downloadFeedback.message : ""
  const headingId = `crowdfunding-press-kit-heading-${safeId}`
  const isDemoVariant = variant === "demo" || model.isDemo

  function announceStatus(message: string) {
    setDownloadFeedback((prev) => ({
      scopeKey,
      message: prev && prev.scopeKey === scopeKey && prev.message === message ? `${message}\u00A0` : message,
    }))
  }

  function handleDownload(format: CrowdfundingPressKitExportFormat) {
    if (!model) return
    if (
      typeof document === "undefined" ||
      typeof Blob === "undefined" ||
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      announceStatus("Trình duyệt hiện tại không hỗ trợ tải tệp trực tiếp.")
      return
    }
    try {
      const bundle = buildCrowdfundingPressKitBundle(model, format)
      const blob = new Blob(["\uFEFF", bundle.content], { type: bundle.mimeType })
      triggerBlobDownload(blob, bundle.filename)
      announceStatus(
        `Đã tải trọn bộ Press Kit (${format === "md" ? "Markdown .md" : "Văn bản .txt"}) với tên tệp ${bundle.filename} ngay trên trình duyệt.`
      )
    } catch {
      announceStatus("Không thể tải tệp Press Kit lúc này. Vui lòng thử lại hoặc dùng nút Sao chép từng kênh.")
    }
  }

  const HeadingTag = headingLevel
  const ChannelHeadingTag = headingLevel === "h2" ? "h3" : "h4"

  return (
    <section
      aria-labelledby={headingId}
      data-crowdfunding-press-kit
      data-press-kit-variant={isDemoVariant ? "demo" : "workbench"}
      data-press-kit-origin={model.origin}
      className={cn("min-w-0 print:hidden", headingLevel === "h3" ? "rounded-md bg-surface p-4 sm:p-6" : "", className)}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <HeadingTag id={headingId} className={headingLevel === "h2" ? "text-h2 text-fg" : "text-h3 text-fg"}>
            Bộ Press Kit & Kênh cộng đồng VN
          </HeadingTag>
          <Badge tone={isDemoVariant ? "accent" : "brand"} wrap>
            4 kênh VN · 0 đồng AI
          </Badge>
          {isDemoVariant && (
            <Badge tone="neutral" wrap data-press-kit-demo-badge>
              Xem trước từ dự án mẫu
            </Badge>
          )}
          <InfoTip
            id={`crowdfunding-press-kit-tip-${safeId}`}
            variant="help"
            label="Giải thích nguyên tắc tạo bộ Press Kit không dùng AI và không chứa dữ liệu cá nhân"
          >
            Toàn bộ 4 mẫu truyền thông (Facebook Group, Discord/Reddit, kịch bản TikTok/Reels 45 giây và tin nhắn mời
            KOL/Reviewer) được tạo tức thì ngay trên trình duyệt từ thông tin công khai của dự án (0 đồng chi phí AI),
            tự động lược bỏ SĐT, email cá nhân, số tài khoản theo Nghị định 13/2023 và chỉ gắn đường dẫn HTTPS chính
            thức trên Give.vn.
          </InfoTip>
        </div>

        <p className="max-w-[68ch] text-sm text-muted">
          {isDemoVariant
            ? "Xem trước trọn bộ 4 mẫu giới thiệu chuẩn cộng đồng Việt Nam (Facebook Group, Discord/Reddit, kịch bản TikTok 45 giây, tin nhắn mời KOL/Reviewer) mà tác giả gọi vốn trên Give.vn nhận sẵn miễn phí."
            : "Sẵn sàng 4 mẫu giới thiệu chuẩn kênh cộng đồng Việt Nam (Facebook Group, Discord/Reddit, kịch bản TikTok 45 giây và tin nhắn mời KOL) kèm tải tệp .md / .txt ngay trên trình duyệt."}
        </p>
      </div>

      <details
        ref={detailsRef}
        data-crowdfunding-press-kit-disclosure
        className="group mt-4"
        onToggle={(event) => setIsOpen(event.currentTarget.open)}
      >
        <summary
          data-press-kit-toggle
          className={buttonClass({
            variant: "secondary",
            size: "sm",
            className: "min-h-11 cursor-pointer list-none max-sm:w-full sm:min-h-9 [&::-webkit-details-marker]:hidden",
          })}
        >
          <ShareIcon width={18} height={18} />
          {isOpen ? "Thu gọn bộ Press Kit (4 kênh VN)" : "Mở bộ Press Kit & 4 mẫu cộng đồng VN"}
        </summary>

        {isOpen && (
          <div
            data-press-kit-content
            data-press-kit-active-channel={activeChannelId}
            className={cn(
              "mt-4 min-w-0 space-y-5 rounded-md p-4 sm:p-5",
              headingLevel === "h3" ? "bg-raised" : "bg-surface"
            )}
          >
            {/* Polite status live region for browser-local downloads */}
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-press-kit-live>
              {activeDownloadStatus}
            </p>

            {/* 1-tap full Press Kit download bar (.md / .txt) */}
            <div className="flex min-w-0 flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-fg">Tải trọn bộ Press Kit (gồm cả 4 kênh + hồ sơ nhanh)</p>
                <p className="text-xs text-muted">
                  Tạo tệp 100% trên trình duyệt, không gửi dữ liệu ra ngoài, sẵn sàng gửi nhóm truyền thông hoặc KOL.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-press-kit-download="md"
                  className="min-h-11 max-sm:w-full"
                  onClick={() => handleDownload("md")}
                >
                  <DownloadIcon width={18} height={18} />
                  Tải Press Kit (.md)
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-press-kit-download="txt"
                  className="min-h-11 max-sm:w-full"
                  onClick={() => handleDownload("txt")}
                >
                  <DownloadIcon width={18} height={18} />
                  Tải Press Kit (.txt)
                </Button>
              </div>
            </div>

            {/* 4-channel interactive switcher */}
            <ClientTabs
              value={activeChannelId}
              onValueChange={(next) => {
                setPickedChannel({
                  scopeKey,
                  channelId: next as CrowdfundingPressKitChannelId,
                })
              }}
              className="min-w-0"
            >
              <ClientTabsList aria-label="Chọn kênh cộng đồng Việt Nam trong bộ Press Kit">
                {model.channels.map((channel) => (
                  <ClientTabsTrigger key={channel.id} value={channel.id} data-press-kit-channel-tab={channel.id}>
                    {channel.tabLabel}
                  </ClientTabsTrigger>
                ))}
              </ClientTabsList>

              {model.channels.map((channel) => (
                <ClientTabsContent
                  key={channel.id}
                  value={channel.id}
                  data-press-kit-channel-panel={channel.id}
                  className="mt-4 space-y-3"
                >
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <ChannelHeadingTag className="text-base font-semibold text-fg">
                          {channel.title}
                        </ChannelHeadingTag>
                        <Badge tone="neutral" wrap>
                          {channel.channelBadge}
                        </Badge>
                      </div>
                      <p className="max-w-[68ch] text-sm text-muted">{channel.hint}</p>
                    </div>
                    <span data-press-kit-channel-copy={channel.id} className="inline-flex shrink-0 max-sm:w-full">
                      <CopyButton
                        value={channel.body}
                        label={channel.copyLabel}
                        name={channel.copyName}
                        className="min-h-11 max-sm:w-full"
                      />
                    </span>
                  </div>

                  <pre
                    data-press-kit-channel-preview={channel.id}
                    className={cn(
                      "overflow-x-auto rounded-md p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg tabular-nums",
                      headingLevel === "h3" ? "bg-surface" : "bg-raised"
                    )}
                  >
                    {channel.body}
                  </pre>
                </ClientTabsContent>
              ))}
            </ClientTabs>
          </div>
        )}
      </details>
    </section>
  )
}
