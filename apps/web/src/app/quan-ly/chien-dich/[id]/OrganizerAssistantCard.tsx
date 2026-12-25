"use client"

import Link from "next/link"
import { useId, useState } from "react"

import { DosClawChatPanel } from "@/components/assistant/DosClawChatPanel"
import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { ChevronDownIcon, MessageIcon, SparkIcon } from "@/components/ui/icons"
import type { QuickPrompt } from "@/lib/dosclaw-chat/types"

export const ORGANIZER_ASSISTANT_SECTION_ID = "organizer-assistant"

/**
 * Explicit `#264` co-organizer isolation notice forwarded to `DosClawChatPanel`
 * whenever `isOwner === false` (`role === "editor"`).
 */
export const EDITOR_SCOPE_NOTICE_VI =
  "Bạn đang sử dụng trợ lý với quyền đồng tổ chức (chỉ xem nội dung): trợ lý chỉ tham chiếu nội dung chiến dịch, hoàn toàn không truy cập số điện thoại, tài khoản nhận tiền hay hồ sơ pháp lý của chủ chiến dịch."

export const ORGANIZER_CANONICAL_LINKS = [
  { href: "/tro-ly", label: "Mở toàn trang Trợ lý AI" },
  { href: "/nghi-dinh-93", label: "Nghị định 93" },
  { href: "/du-toan", label: "Lập dự toán" },
  { href: "/kiem-tra-ai", label: "Kiểm tra AI" },
] as const

export const OWNER_QUICK_PROMPTS: readonly QuickPrompt[] = [
  {
    id: "org-decree93-review",
    labelVi: "Rà soát Nghị định 93/2021",
    promptVi:
      "Hãy rà soát các yêu cầu bắt buộc theo Nghị định 93/2021/NĐ-CP mà chiến dịch này cần chuẩn bị đầy đủ trước khi gửi duyệt.",
  },
  {
    id: "org-story-transparency",
    labelVi: "Minh bạch câu chuyện chiến dịch",
    promptVi:
      "Gợi ý cách hoàn thiện câu chuyện chiến dịch, thông tin người thụ hưởng và lịch cập nhật tiến độ để tăng độ tin cậy với người ủng hộ.",
  },
  {
    id: "org-milestone-budget",
    labelVi: "Kiểm tra dự toán & mốc giải ngân",
    promptVi: "Hướng dẫn kiểm tra bảng dự toán chi tiết và chia các mốc giải ngân hợp lý để khớp với mục tiêu gây quỹ.",
  },
  {
    id: "org-statement-evidence",
    labelVi: "Hướng dẫn chứng từ & sao kê",
    promptVi:
      "Cần chuẩn bị những hóa đơn, biên bản bàn giao và chứng từ giải trình sao kê nào để công khai minh bạch trên Give?",
  },
]

export const EDITOR_QUICK_PROMPTS: readonly QuickPrompt[] = [
  {
    id: "org-decree93-review",
    labelVi: "Rà soát Nghị định 93/2021",
    promptVi:
      "Hãy rà soát các yêu cầu công khai nội dung theo Nghị định 93/2021/NĐ-CP mà chiến dịch này cần thể hiện rõ trong câu chuyện.",
  },
  {
    id: "org-story-transparency",
    labelVi: "Minh bạch câu chuyện chiến dịch",
    promptVi:
      "Gợi ý cách hoàn thiện câu chuyện chiến dịch, thông tin người thụ hưởng và câu hỏi thường gặp để người ủng hộ dễ theo dõi.",
  },
  {
    id: "org-milestone-budget",
    labelVi: "Kiểm tra dự toán & mốc giải ngân",
    promptVi: "Hướng dẫn kiểm tra bảng dự toán chi tiết và chia các mốc giải ngân hợp lý để khớp với mục tiêu gây quỹ.",
  },
  {
    id: "org-editor-updates-report",
    labelVi: "Cập nhật tiến độ & báo cáo tổng kết",
    promptVi:
      "Hướng dẫn cách viết bản cập nhật tiến độ minh bạch và báo cáo tổng kết nội dung chiến dịch cho người ủng hộ.",
  },
]

export interface OrganizerAssistantCardProps {
  campaignId: string
  isOwner: boolean
  /** Optional initial expanded state (defaults to collapsed so the editor stays calm). */
  defaultOpen?: boolean
  /** Optional `fetch` override for tests; forwarded to `DosClawChatPanel`. */
  fetchImpl?: typeof fetch
}

/**
 * Collapsible Organizer DOS Claw Assistant card mounted alongside `AiPrecheckCard`
 * in the Campaign Editor (`/quan-ly/chien-dich/[id]`, DOS/Give#575).
 *
 * Design & isolation invariants:
 * - Zero nested `.card .card`: collapsed renders a single flat `.card`; expanded
 *   lifts the outer `.card` so `DosClawChatPanel` is the sole `.card` surface.
 * - Uses `variant="secondary"` on the toggle button and `sendButtonVariant="secondary"`
 *   on `DosClawChatPanel` so "Gửi duyệt" stays the sole `.btn-primary` in the editor.
 * - Strict `#264` co-organizer isolation: accepts only `{ campaignId, isOwner }`
 *   (zero owner phone, bank account, or legal-name PII props) and forwards explicit
 *   `content_only` `scopeNoticeVi` when `isOwner === false`.
 */
export function OrganizerAssistantCard({
  campaignId,
  isOwner,
  defaultOpen = false,
  fetchImpl,
}: OrganizerAssistantCardProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const baseId = useId()
  const headingId = "organizer-assistant-title"
  const panelId = `${baseId}-panel`

  const scope = isOwner ? "owner" : "content_only"
  const scopeNoticeVi = isOwner ? undefined : EDITOR_SCOPE_NOTICE_VI
  const quickPrompts = isOwner ? OWNER_QUICK_PROMPTS : EDITOR_QUICK_PROMPTS

  return (
    <section
      id={ORGANIZER_ASSISTANT_SECTION_ID}
      aria-labelledby={headingId}
      data-organizer-assistant-card
      data-assistant-scope={scope}
      className={isOpen ? "min-w-0 scroll-mt-24 space-y-4" : "min-w-0 scroll-mt-24 card p-4 sm:p-6"}
    >
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id={headingId} className="flex items-center gap-2 text-h3 text-fg">
            <SparkIcon width={20} height={20} className="shrink-0 text-primary" />
            <span>Trợ lý AI chuẩn bị chiến dịch</span>
          </h2>
          {!isOwner && (
            <Badge tone="info" wrap data-editor-scope-badge>
              Đồng tổ chức · Chỉ xem nội dung
            </Badge>
          )}
        </div>

        <p className="mt-2 max-w-[68ch] text-sm text-muted">
          {isOwner
            ? "Trao đổi trực tiếp với Trợ lý AI Give để rà soát Nghị định 93/2021, hoàn thiện câu chuyện minh bạch, kiểm tra dự toán các mốc giải ngân và chuẩn bị chứng từ sao kê."
            : "Trao đổi với Trợ lý AI Give để hoàn thiện câu chuyện, dự toán và nội dung minh bạch theo Nghị định 93/2021. Ở quyền đồng tổ chức, trợ lý chỉ xem nội dung chiến dịch và hoàn toàn không truy cập số điện thoại, tài khoản nhận tiền hay hồ sơ pháp lý của chủ chiến dịch."}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 gap-2"
            aria-expanded={isOpen}
            aria-controls={panelId}
            data-organizer-assistant-toggle
            onClick={() => setIsOpen((prev) => !prev)}
          >
            <MessageIcon width={20} height={20} />
            <span>{isOpen ? "Thu gọn trợ lý AI" : "Mở trợ lý AI"}</span>
            <ChevronDownIcon width={20} height={20} className={isOpen ? "shrink-0 rotate-180" : "shrink-0"} />
          </Button>
          <span className="text-sm text-muted">Hội thoại chỉ lưu tạm trong phiên · Không làm thay đổi bản nháp.</span>
        </div>

        <nav aria-label="Tài liệu và công cụ minh bạch" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {ORGANIZER_CANONICAL_LINKS.map((item) => (
            <Link key={item.href} href={item.href} className="inline-flex min-h-11 items-center text-sm link">
              {item.label}
            </Link>
          ))}
        </nav>
      </div>

      <div id={panelId} hidden={!isOpen} className={isOpen ? "min-w-0" : undefined} data-organizer-assistant-panel>
        {isOpen && (
          <DosClawChatPanel
            mode="organizer"
            campaignId={campaignId}
            scopeNoticeVi={scopeNoticeVi}
            sendButtonVariant="secondary"
            compact
            headingLevel="h3"
            quickPrompts={quickPrompts}
            fetchImpl={fetchImpl}
          />
        )}
      </div>
    </section>
  )
}
