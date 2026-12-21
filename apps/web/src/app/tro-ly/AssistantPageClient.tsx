"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { DosClawChatPanel } from "@/components/assistant/DosClawChatPanel"
import type { QuickPrompt } from "@/lib/dosclaw-chat/types"
import { cn } from "@/lib/utils"

/** Width of each horizontal overflow fade (`w-6`), in pixels (DESIGN.md 6 Tabs). */
const TAB_FADE_PX = 24

export type PublicAssistantRole = "donor" | "organizer" | "csr"

export interface PublicAssistantRoleConfig {
  readonly id: PublicAssistantRole
  readonly labelVi: string
  readonly subtitleVi: string
  readonly quickPrompts: readonly QuickPrompt[]
}

export const PUBLIC_ASSISTANT_ROLES: readonly PublicAssistantRoleConfig[] = [
  {
    id: "donor",
    labelVi: "Người ủng hộ",
    subtitleVi: "Hỏi cách kiểm tra độ tin cậy chiến dịch, tự xem sao kê và biết tiền ủng hộ đi về đâu.",
    quickPrompts: [
      {
        id: "donor-trust-check",
        labelVi: "Làm sao biết chiến dịch có đáng tin?",
        promptVi:
          "Trước khi ủng hộ, tôi cần kiểm tra những dấu hiệu nào để biết chiến dịch có uy tín và tránh lừa đảo?",
      },
      {
        id: "donor-money-flow",
        labelVi: "Tiền ủng hộ có đi thẳng tới người nhận không?",
        promptVi:
          "Give có áp dụng mô hình không giữ tiền quyên góp không? Tiền ủng hộ của tôi đi thẳng về đâu và kiểm chứng thế nào?",
      },
      {
        id: "donor-statement-check",
        labelVi: "Cách tự xem và kiểm tra sao kê",
        promptVi: "Làm sao để tôi tự kiểm tra sao kê ngân hàng và đối chiếu khoản tiền mình đã ủng hộ trên Give?",
      },
      {
        id: "donor-budget-milestones",
        labelVi: "Xem dự toán & kế hoạch chi tiêu ở đâu?",
        promptVi:
          "Một chiến dịch cần công khai bảng dự toán và mốc giải ngân như thế nào để người ủng hộ theo dõi chi tiêu?",
      },
    ],
  },
  {
    id: "organizer",
    labelVi: "Người tổ chức",
    subtitleVi: "Hỏi cách chuẩn bị chiến dịch minh bạch, chia mốc giải ngân và tuân thủ Nghị định 93/2021.",
    quickPrompts: [
      {
        id: "organizer-start-campaign",
        labelVi: "Cần chuẩn bị gì khi mở chiến dịch?",
        promptVi:
          "Tôi muốn tạo chiến dịch thiện nguyện trên Give thì cần chuẩn bị hồ sơ, câu chuyện và tài khoản chuyên biệt như thế nào?",
      },
      {
        id: "organizer-decree93-rules",
        labelVi: "Quy định Nghị định 93 cần nhớ",
        promptVi:
          "Tóm tắt dễ hiểu các quy định chính của Nghị định 93/2021 về tài khoản chuyên biệt, thời hạn tiếp nhận 90 ngày và công khai sao kê.",
      },
      {
        id: "organizer-budget-milestones",
        labelVi: "Cách lập dự toán & chia mốc giải ngân",
        promptVi: "Hướng dẫn cách lập bảng dự toán chi tiết và chia mốc giải ngân hợp lý kèm chứng từ cần chuẩn bị.",
      },
      {
        id: "organizer-receipt-privacy",
        labelVi: "Cách che thông tin cá nhân trên hóa đơn",
        promptVi:
          "Khi tải ảnh hóa đơn giải ngân lên chiến dịch, tôi cần che thông tin cá nhân như CCCD và số điện thoại như thế nào?",
      },
    ],
  },
  {
    id: "csr",
    labelVi: "Doanh nghiệp CSR",
    subtitleVi: "Hỏi về tài trợ đối ứng 1:1, đối soát sao kê ngân hàng và xuất báo cáo minh bạch cho doanh nghiệp.",
    quickPrompts: [
      {
        id: "csr-matching-how",
        labelVi: "Tài trợ đối ứng 1:1 hoạt động ra sao?",
        promptVi:
          "Chương trình tài trợ đối ứng CSR 1:1 dành cho doanh nghiệp trên Give hoạt động như thế nào và tiền chuyển trực tiếp ra sao?",
      },
      {
        id: "csr-proposal-docs",
        labelVi: "Hồ sơ cần có để doanh nghiệp tài trợ",
        promptVi:
          "Doanh nghiệp cần kiểm tra bảng dự toán, mốc giải ngân và tiêu chí minh bạch nào trước khi quyết định tài trợ đối ứng?",
      },
      {
        id: "csr-impact-report",
        labelVi: "Xuất báo cáo thu chi công khai cho công ty",
        promptVi:
          "Doanh nghiệp có thể xem và tải báo cáo minh bạch thu chi kèm sao kê công khai theo Nghị định 93 như thế nào?",
      },
      {
        id: "csr-bank-reconciliation",
        labelVi: "Cách đối soát sao kê ngân hàng minh bạch",
        promptVi:
          "Give hỗ trợ đối soát sao kê ngân hàng công khai cho những ngân hàng nào và doanh nghiệp tự kiểm chứng ra sao?",
      },
    ],
  },
]

export interface AssistantPageClientProps {
  /** Optional subtitle override; defaults to the active role's everyday-Vietnamese guidance. */
  subtitleVi?: string
  /** Initial selected role tab; defaults to `"donor"` (Người ủng hộ). */
  defaultRole?: PublicAssistantRole
  /** Optional `fetch` override forwarded to `DosClawChatPanel` for tests. */
  fetchImpl?: typeof fetch
}

/**
 * Client wrapper for the public Give AI Assistant page (`/tro-ly`, DOS/Give#574, #1063).
 *
 * Renders 1-tap accessible role tabs (`Người ủng hộ`, `Người tổ chức`, `Doanh nghiệp CSR`)
 * using DESIGN.md Section 6 Tabs & `modern-web-guidance` (`tabs`: roving tabindex,
 * selection follows focus, horizontal overflow scroll with edge fades, border-based
 * active underline, no `aria-controls`) wired to a single persistent `DosClawChatPanel`
 * so switching roles refreshes everyday-Vietnamese quick prompts without resetting the
 * active chat conversation.
 */
export function AssistantPageClient({ subtitleVi, defaultRole = "donor", fetchImpl }: AssistantPageClientProps) {
  const baseId = useId()
  const [activeRole, setActiveRole] = useState<PublicAssistantRole>(defaultRole)
  const [more, setMore] = useState({ left: false, right: false })
  const tablistRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const activeRoleConfig = PUBLIC_ASSISTANT_ROLES.find((role) => role.id === activeRole) ?? PUBLIC_ASSISTANT_ROLES[0]

  useEffect(() => {
    const el = tablistRef.current
    if (!el) return

    const update = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
    }

    update()
    el.addEventListener("scroll", update, { passive: true })

    const reveal = (event: FocusEvent) => {
      const focused = event.target
      if (!(focused instanceof HTMLElement) || focused === el || !focused.matches(":focus-visible")) return
      const box = el.getBoundingClientRect()
      const rect = focused.getBoundingClientRect()
      if (rect.left < box.left + TAB_FADE_PX || rect.width > box.width - 2 * TAB_FADE_PX) {
        el.scrollLeft += rect.left - box.left - TAB_FADE_PX
      } else if (rect.right > box.right - TAB_FADE_PX) {
        el.scrollLeft += rect.right - box.right + TAB_FADE_PX
      }
    }

    el.addEventListener("focusin", reveal)

    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null
    resize?.observe(el)
    if (resize) {
      for (const child of el.children) resize.observe(child)
    }

    return () => {
      el.removeEventListener("scroll", update)
      el.removeEventListener("focusin", reveal)
      resize?.disconnect()
    }
  }, [])

  function activateRoleAt(index: number, shouldFocus: boolean) {
    const nextConfig = PUBLIC_ASSISTANT_ROLES[index]
    if (!nextConfig) return
    setActiveRole(nextConfig.id)
    const tabEl = tabRefs.current[index]
    if (tabEl) {
      if (shouldFocus) tabEl.focus()
      if (typeof tabEl.scrollIntoView === "function") {
        tabEl.scrollIntoView({ block: "nearest", inline: "nearest" })
      }
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    const count = PUBLIC_ASSISTANT_ROLES.length
    switch (event.key) {
      case "ArrowRight": {
        event.preventDefault()
        activateRoleAt((currentIndex + 1) % count, true)
        break
      }
      case "ArrowLeft": {
        event.preventDefault()
        activateRoleAt((currentIndex - 1 + count) % count, true)
        break
      }
      case "Home": {
        event.preventDefault()
        activateRoleAt(0, true)
        break
      }
      case "End": {
        event.preventDefault()
        activateRoleAt(count - 1, true)
        break
      }
    }
  }

  const activeTabId = `${baseId}-role-tab-${activeRoleConfig.id}`

  return (
    <div className="min-w-0" data-assistant-workspace>
      {/* 1-tap role tabs (DESIGN.md 6 Tabs) */}
      <div className="relative border-b border-border">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Chọn vai trò để xem câu hỏi gợi ý"
          data-assistant-role-tabs
          className="-mx-1 -mb-px flex [scrollbar-width:none] items-center gap-6 overflow-x-auto overscroll-x-contain px-1"
        >
          {PUBLIC_ASSISTANT_ROLES.map((roleConfig, index) => {
            const isSelected = roleConfig.id === activeRoleConfig.id
            const tabId = `${baseId}-role-tab-${roleConfig.id}`
            return (
              <button
                key={roleConfig.id}
                ref={(el) => {
                  tabRefs.current[index] = el
                }}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-role-tab={roleConfig.id}
                onClick={() => activateRoleAt(index, false)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "relative -mx-1 inline-flex h-11 shrink-0 cursor-pointer items-center rounded px-1 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150",
                  "outline-none focus:outline-none",
                  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary focus-visible:outline-solid",
                  "motion-reduce:transition-none",
                  "after:absolute after:inset-x-1 after:bottom-0 after:border-b-2 after:border-transparent after:transition-colors after:duration-150 motion-reduce:after:transition-none",
                  "text-muted hover:text-fg hover:after:border-border",
                  "aria-selected:text-fg aria-selected:after:border-primary"
                )}
              >
                {roleConfig.labelVi}
              </button>
            )
          })}
        </div>

        <span
          aria-hidden="true"
          data-tabs-fade="left"
          className={cn(
            "pointer-events-none absolute top-0 bottom-0.5 left-0 w-6 bg-linear-to-r from-bg via-bg/85 to-transparent transition-opacity duration-150 motion-reduce:transition-none noscript:hidden",
            more.left ? "opacity-100" : "opacity-0"
          )}
        />
        <span
          aria-hidden="true"
          data-tabs-fade="right"
          className={cn(
            "pointer-events-none absolute top-0 right-0 bottom-0.5 w-6 bg-linear-to-l from-bg via-bg/85 to-transparent transition-opacity duration-150 motion-reduce:transition-none noscript:hidden",
            more.right ? "opacity-100" : "opacity-0"
          )}
        />
      </div>

      {/* Persistent tabpanel so switching role tabs refreshes quick prompts while preserving conversation history */}
      <div
        role="tabpanel"
        aria-labelledby={activeTabId}
        data-active-role={activeRoleConfig.id}
        className="mt-4 min-w-0"
      >
        <DosClawChatPanel
          mode="public"
          sendButtonVariant="primary"
          headingLevel="h2"
          compact
          titleVi="Hỏi đáp trực tiếp"
          subtitleVi={subtitleVi ?? activeRoleConfig.subtitleVi}
          quickPrompts={activeRoleConfig.quickPrompts}
          fetchImpl={fetchImpl}
        />
      </div>
    </div>
  )
}
