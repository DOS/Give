"use client"

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { buttonClass } from "@/components/ui/Button"
import { HeartIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  getCampaignStarterTemplate,
  getStarterTemplatesByType,
  hasUserTypedDraftContent,
  type CampaignStarterTemplate,
  type CampaignStarterTemplateId,
  type UserDraftContentInput,
} from "@/lib/campaign-starter-templates"
import type { CampaignType } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

export interface CampaignStarterTemplatesProps {
  /** Currently active starter template ID, if any. */
  activeTemplateId?: CampaignStarterTemplateId | null
  /** Campaign type controlling the initial/synced template tab (`back` by default). */
  defaultGroup?: CampaignType
  /** Current form field values used to guard against silently overwriting user input. */
  currentDraft: UserDraftContentInput
  /** Called immediately on empty/untouched drafts, or after inline confirmation on user-typed drafts. */
  onApplyTemplate: (template: CampaignStarterTemplate) => void
  className?: string
}

const STARTER_GROUP_TABS: readonly { type: CampaignType; label: string }[] = [
  { type: "back", label: "Gọi vốn cộng đồng" },
  { type: "give", label: "Từ thiện" },
]

/**
 * Compact 1-click starter template strip for Step 1 of `/tao-chien-dich` (Give v103C, DOS/Give#1413;
 * crowdfunding-first tabs added in Give v139A, DOS/Give#1808).
 *
 * Shows Vietnamese crowdfunding (`back`) starter templates first under an accessible tablist,
 * with charity (`give`) templates grouped under the secondary tab. Never calls `window.confirm()`;
 * when the organizer has already typed content, renders an accessible inline `role="group"`
 * confirmation bar before overwriting.
 */
export function CampaignStarterTemplates({
  activeTemplateId = null,
  defaultGroup,
  currentDraft,
  onApplyTemplate,
  className,
}: CampaignStarterTemplatesProps) {
  const baseId = useId()
  const labelId = `${baseId}-label`
  const infoId = `${baseId}-info`
  const backTabId = `${baseId}-tab-back`
  const giveTabId = `${baseId}-tab-give`

  const activeTemplate = getCampaignStarterTemplate(activeTemplateId)
  const fallbackGroup: CampaignType = defaultGroup ?? activeTemplate?.type ?? "back"
  const [userSelectedGroup, setUserSelectedGroup] = useState<CampaignType | null>(null)
  const [pendingTemplate, setPendingTemplate] = useState<CampaignStarterTemplate | null>(null)
  const [prevDefaultGroup, setPrevDefaultGroup] = useState<CampaignType | undefined>(defaultGroup)
  if (prevDefaultGroup !== defaultGroup) {
    setPrevDefaultGroup(defaultGroup)
    if (userSelectedGroup !== null) {
      setUserSelectedGroup(null)
    }
    if (pendingTemplate !== null) {
      setPendingTemplate(null)
    }
  }
  const activeGroup: CampaignType = userSelectedGroup ?? fallbackGroup

  const [announcement, setAnnouncement] = useState<{ text: string; seq: number }>({ text: "", seq: 0 })
  const tabRefs = useRef<Partial<Record<CampaignType, HTMLButtonElement | null>>>({})
  const buttonRefs = useRef<Partial<Record<CampaignStarterTemplateId, HTMLButtonElement | null>>>({})
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)

  const backTemplates = getStarterTemplatesByType("back")
  const giveTemplates = getStarterTemplatesByType("give")
  const templatesByGroup: Record<CampaignType, readonly CampaignStarterTemplate[]> = {
    back: backTemplates,
    give: giveTemplates,
  }

  const hasUserDraft = hasUserTypedDraftContent(currentDraft, activeTemplateId)
  const [prevHasUserDraft, setPrevHasUserDraft] = useState(hasUserDraft)
  if (prevHasUserDraft !== hasUserDraft) {
    setPrevHasUserDraft(hasUserDraft)
    if (!hasUserDraft && pendingTemplate !== null) {
      setPendingTemplate(null)
    }
  }
  const activePendingTemplate = hasUserDraft ? pendingTemplate : null

  useEffect(() => {
    if (activePendingTemplate) {
      cancelButtonRef.current?.focus()
    }
  }, [activePendingTemplate])

  const announce = useCallback((text: string) => {
    setAnnouncement((prev) => ({ text, seq: prev.seq + 1 }))
  }, [])

  const applyTemplate = useCallback(
    (template: CampaignStarterTemplate, restoreFocus: boolean) => {
      setPendingTemplate(null)
      onApplyTemplate(template)
      announce(`Đã điền mẫu "${template.label}". Bạn có thể sửa lại mọi thông tin trước khi tiếp tục.`)
      if (restoreFocus) {
        buttonRefs.current[template.id]?.focus()
      }
    },
    [announce, onApplyTemplate]
  )

  const handleTemplateClick = useCallback(
    (template: CampaignStarterTemplate) => {
      if (hasUserDraft) {
        setPendingTemplate(template)
        announce(`Thay nội dung hiện tại bằng mẫu "${template.label}"? Chọn xác nhận hoặc giữ nội dung đang viết.`)
        return
      }
      applyTemplate(template, false)
    },
    [announce, applyTemplate, hasUserDraft]
  )

  const handleCancelOverwrite = useCallback(() => {
    const cancelledId = activePendingTemplate?.id
    setPendingTemplate(null)
    if (cancelledId) {
      buttonRefs.current[cancelledId]?.focus()
    }
  }, [activePendingTemplate])

  const handleContainerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape" && activePendingTemplate) {
        event.preventDefault()
        handleCancelOverwrite()
      }
    },
    [activePendingTemplate, handleCancelOverwrite]
  )

  const handleTabKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = STARTER_GROUP_TABS.length
    let nextIndex: number | null = null
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % count
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + count) % count
    } else if (event.key === "Home") {
      nextIndex = 0
    } else if (event.key === "End") {
      nextIndex = count - 1
    }
    if (nextIndex === null) return
    event.preventDefault()
    const nextType = STARTER_GROUP_TABS[nextIndex].type
    setPendingTemplate(null)
    setUserSelectedGroup(nextType)
    tabRefs.current[nextType]?.focus()
  }, [])

  function renderTemplateButton(template: CampaignStarterTemplate) {
    const isActive = activeTemplateId === template.id
    const isPending = activePendingTemplate?.id === template.id
    const isCharity = template.type === "give"
    return (
      <button
        key={template.id}
        ref={(el) => {
          buttonRefs.current[template.id] = el
        }}
        type="button"
        aria-pressed={isActive}
        data-starter-template-id={template.id}
        onClick={() => handleTemplateClick(template)}
        className={cn(
          "flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-md border px-3.5 py-2.5 text-left transition-colors duration-150 motion-reduce:transition-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          isActive
            ? "border-primary bg-primary-soft ring-1 ring-primary"
            : isPending
              ? "border-primary bg-surface"
              : "border-border bg-raised hover:bg-surface"
        )}
      >
        <span className="inline-flex w-full min-w-0 items-center gap-2">
          {isCharity ? (
            <HeartIcon width={16} height={16} className="shrink-0 text-primary" />
          ) : (
            <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
          )}
          <span className="min-w-0 text-sm font-semibold break-words text-fg">{template.label}</span>
        </span>
        <span className="text-sm text-muted tabular-nums">
          {isCharity ? "Từ thiện" : "Dự án sáng tạo"} · {formatVnd(template.goalAmount)} · {template.durationDays} ngày
        </span>
        <span className="line-clamp-1 text-sm text-muted">{template.shortDescription}</span>
      </button>
    )
  }

  return (
    <div data-campaign-starter-templates onKeyDown={handleContainerKeyDown} className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span id={labelId} className="text-sm font-medium text-fg">
          Chọn mẫu khởi tạo nhanh
        </span>
        <InfoTip id={infoId} variant="help" label="Giải thích cách hoạt động của mẫu khởi tạo nhanh">
          Chọn mẫu gọi vốn cộng đồng hoặc từ thiện để điền sẵn tiêu đề, tóm tắt, khung câu chuyện và mục tiêu gợi ý
          trong 5 phút. Nội dung bạn đã tự viết sẽ luôn hỏi xác nhận trước khi thay thế.
        </InfoTip>
      </div>

      <div
        role="tablist"
        aria-label="Nhóm mẫu khởi tạo chiến dịch"
        className="flex flex-nowrap gap-4 overflow-x-auto border-b border-border"
      >
        {STARTER_GROUP_TABS.map((tab, index) => {
          const isSelected = activeGroup === tab.type
          const tabId = tab.type === "back" ? backTabId : giveTabId
          const count = templatesByGroup[tab.type].length
          return (
            <button
              key={tab.type}
              ref={(el) => {
                tabRefs.current[tab.type] = el
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              data-starter-group-tab={tab.type}
              onClick={() => {
                setPendingTemplate(null)
                setUserSelectedGroup(tab.type)
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 px-1 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary",
                isSelected
                  ? cn(
                      "text-fg after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:content-['']",
                      tab.type === "back" ? "after:border-accent" : "after:border-primary"
                    )
                  : "text-muted hover:text-fg"
              )}
            >
              {tab.type === "back" ? (
                <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
              ) : (
                <HeartIcon width={16} height={16} className="shrink-0 text-primary" />
              )}
              <span>
                {tab.label} ({count})
              </span>
            </button>
          )
        })}
      </div>

      {STARTER_GROUP_TABS.map((tab) => {
        const isSelected = activeGroup === tab.type
        const tabId = tab.type === "back" ? backTabId : giveTabId
        return (
          <div
            key={tab.type}
            role="tabpanel"
            aria-labelledby={tabId}
            data-starter-group-panel={tab.type}
            hidden={!isSelected}
          >
            <div
              role="group"
              aria-labelledby={tabId}
              aria-describedby={infoId}
              className="grid gap-2.5 sm:grid-cols-2 [&>*]:min-w-0"
            >
              {templatesByGroup[tab.type].map(renderTemplateButton)}
            </div>
          </div>
        )
      })}

      {activePendingTemplate && (
        <div
          role="group"
          aria-label="Xác nhận thay nội dung bằng mẫu khởi tạo nhanh"
          data-starter-overwrite-confirm={activePendingTemplate.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 text-sm text-fg"
        >
          <p className="min-w-0 flex-1 break-words">
            Thay nội dung hiện tại bằng mẫu này?{" "}
            <span className="font-semibold text-fg">&ldquo;{activePendingTemplate.label}&rdquo;</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-starter-confirm-apply="true"
              onClick={() => applyTemplate(activePendingTemplate, true)}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
            >
              Thay bằng mẫu này
            </button>
            <button
              ref={cancelButtonRef}
              type="button"
              data-starter-confirm-cancel="true"
              onClick={handleCancelOverwrite}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            >
              Giữ nội dung đang viết
            </button>
          </div>
        </div>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {announcement.text ? <span key={announcement.seq}>{announcement.text}</span> : null}
      </div>
    </div>
  )
}
