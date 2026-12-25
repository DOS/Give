"use client"

import { useId, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { ChevronDownIcon, ImageIcon, LockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { DEMO_SAMPLE_BADGE, type DemoCampaignUpdate } from "@/lib/demo-campaign-shared"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

export interface DemoUpdatesPanelProps {
  projectTitle: string
  isBack: boolean
  updates: readonly DemoCampaignUpdate[]
}

/**
 * Timestamped organizer updates with expandable full prose and a GoFundMe-style
 * "Xem tất cả cập nhật" Radix Dialog modal (DOS/Give#984).
 */
export function DemoUpdatesPanel({ projectTitle, isBack, updates }: DemoUpdatesPanelProps) {
  const uid = useId()
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() =>
    updates[0] ? { [updates[0].id]: true } : {}
  )
  const [allDialogOpen, setAllDialogOpen] = useState(false)

  function toggleUpdate(updateId: string) {
    setExpandedIds((prev) => ({ ...prev, [updateId]: !prev[updateId] }))
  }

  return (
    <div data-demo-updates-panel className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-h3 text-fg">Cập nhật từ đơn vị thực hiện ({updates.length})</h3>
          <InfoTip label="Giải thích nhật ký cập nhật dự án mẫu">
            Trong chiến dịch thật, mỗi bản cập nhật được gắn dấu thời gian cố định và liên kết trực tiếp với mốc giải
            ngân tương ứng. Toàn bộ nội dung bên dưới là {DEMO_SAMPLE_BADGE.toLowerCase()}.
          </InfoTip>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="md"
          data-demo-updates-open-all
          onClick={() => setAllDialogOpen(true)}
        >
          Xem tất cả cập nhật ({updates.length})
        </Button>
      </div>

      <ol className="space-y-4">
        {updates.map((update) => {
          const isExpanded = Boolean(expandedIds[update.id])
          const isSupportersOnly = update.audience === "supporters_only"
          const panelId = `${uid}-update-body-${update.id}`

          return (
            <li key={update.id} data-demo-update-item={update.id} className="card p-4 sm:p-6">
              <article className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone={isBack ? "accent" : "brand"}>Cập nhật #{update.number}</Badge>
                  {isSupportersOnly && (
                    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
                      <Badge tone="warning" wrap icon={<LockIcon width={14} height={14} />}>
                        Dành riêng người đồng hành
                      </Badge>
                      <InfoTip label="Giải thích bản cập nhật dành riêng người đồng hành">
                        Với dự án sáng tạo (Back), tác giả có thể gửi bản xem trước, hậu trường hoặc mã theo dõi đóng
                        gói riêng cho người đã chọn gói đồng hành. Ở trang mẫu này, nội dung được mở minh họa để bạn
                        trải nghiệm.
                      </InfoTip>
                    </span>
                  )}
                  <time dateTime={update.publishedAt} className="text-sm text-muted tabular-nums">
                    {formatDate(update.publishedAt)}
                  </time>
                </div>

                <h4 className="mt-3 text-h3 text-fg">{update.title}</h4>
                <p className="mt-1 text-sm text-muted">
                  <span className="font-semibold text-fg">{update.authorName}</span> · {update.authorRole}
                </p>

                <div className="mt-3 flex items-start gap-2.5 rounded-md bg-surface p-3 text-sm text-muted">
                  <ImageIcon
                    width={16}
                    height={16}
                    className={cn("mt-0.5 shrink-0", isBack ? "text-accent" : "text-primary")}
                  />
                  <span className="min-w-0">{update.caption}</span>
                </div>

                <p className="mt-3 max-w-[68ch] text-base leading-relaxed text-fg">{update.excerpt}</p>

                {isExpanded && (
                  <div
                    id={panelId}
                    data-demo-update-body={update.id}
                    className="mt-4 space-y-3 border-t border-border pt-4"
                  >
                    {update.body.map((paragraph, index) => (
                      <p key={`${update.id}-p-${index}`} className="max-w-[68ch] text-base leading-relaxed text-fg">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                )}

                <div className="mt-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    data-demo-update-toggle={update.id}
                    onClick={() => toggleUpdate(update.id)}
                  >
                    <span>{isExpanded ? "Thu gọn nội dung" : "Đọc toàn bộ cập nhật"}</span>
                    <ChevronDownIcon
                      width={16}
                      height={16}
                      className={cn(
                        "transition-transform duration-150 motion-reduce:transition-none",
                        isExpanded && "rotate-180"
                      )}
                    />
                  </Button>
                </div>
              </article>
            </li>
          )
        })}
      </ol>

      <Dialog open={allDialogOpen} onOpenChange={setAllDialogOpen}>
        <DialogContent className="max-w-2xl" data-demo-updates-dialog>
          <DialogHeader className="pr-10">
            <DialogTitle>Tất cả cập nhật ({updates.length})</DialogTitle>
            <DialogDescription>
              {projectTitle} · {DEMO_SAMPLE_BADGE}
            </DialogDescription>
          </DialogHeader>

          <ol className="mt-4 divide-y divide-border">
            {updates.map((update) => {
              const isSupportersOnly = update.audience === "supporters_only"
              return (
                <li key={`modal-${update.id}`} className="min-w-0 py-5 first:pt-2 last:pb-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone={isBack ? "accent" : "brand"}>Cập nhật #{update.number}</Badge>
                    {isSupportersOnly && (
                      <Badge tone="warning" wrap icon={<LockIcon width={14} height={14} />}>
                        Dành riêng người đồng hành
                      </Badge>
                    )}
                    <time dateTime={update.publishedAt} className="text-sm text-muted tabular-nums">
                      {formatDate(update.publishedAt)}
                    </time>
                  </div>
                  <p className="mt-2 text-h3 text-fg">{update.title}</p>
                  <p className="mt-1 text-sm text-muted">
                    <span className="font-semibold text-fg">{update.authorName}</span> · {update.authorRole}
                  </p>
                  <p className="mt-2 rounded-md bg-surface p-3 text-sm text-muted">{update.caption}</p>
                  <div className="mt-3 space-y-2.5">
                    {update.body.map((paragraph, index) => (
                      <p
                        key={`modal-${update.id}-p-${index}`}
                        className="max-w-[68ch] text-base leading-relaxed text-fg"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </li>
              )
            })}
          </ol>

          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="secondary" size="md">
                Đóng
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
