"use client"

import clsx from "clsx"
import Link from "next/link"
import { useState, type MouseEvent, type ReactNode } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { LockIcon } from "@/components/ui/icons"
import type { CampaignUpdateVisibility } from "@/lib/campaigns"

/** Character length threshold above which unlocked updates collapse inside the quick-view modal. */
export const UPDATE_MODAL_EXPAND_THRESHOLD = 280

export interface CampaignUpdateModalItem {
  id: string
  anchor: string
  title: string
  publishedAtLabel: string
  visibility: CampaignUpdateVisibility
  locked: boolean
  isLongBody: boolean
  renderedBody: ReactNode
}

export interface CampaignUpdatesModalProps {
  slug: string
  items: readonly CampaignUpdateModalItem[]
}

/**
 * GoFundMe-style "Xem tất cả cập nhật" quick-view Radix Dialog (DOS/Give#986):
 * displays timestamped updates with a `Mới nhất` badge on the latest post,
 * expandable long updates (`Đọc thêm` / `Thu gọn`), intact supporter-only locks,
 * and direct links to `/chien-dich/[slug]/cap-nhat`.
 */
export function CampaignUpdatesModal({ slug, items }: CampaignUpdatesModalProps) {
  const [open, setOpen] = useState(false)
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set())

  if (items.length === 0) return null

  const updatesHubHref = `/chien-dich/${slug}/cap-nhat`

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setExpandedIds(new Set())
    }
  }

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const handleModalListClick = (event: MouseEvent<HTMLOListElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest("a[href]")
    const href = anchor?.getAttribute("href")
    if (href && href.startsWith("#")) {
      handleOpenChange(false)
    }
  }

  return (
    <div data-slot="campaign-updates-toolbar" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => handleOpenChange(true)}>
        Xem tất cả cập nhật ({items.length})
      </Button>
      <Link href={updatesHubHref} className="hit-area text-sm link">
        Trang hành trình &amp; cập nhật
      </Link>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader className="pr-10">
            <DialogTitle>Cập nhật chiến dịch ({items.length})</DialogTitle>
            <DialogDescription>
              Theo dõi tiến độ và thông báo từ người tổ chức theo mốc thời gian mới nhất.
            </DialogDescription>
          </DialogHeader>

          <ol className="mt-4 divide-y divide-border" onClick={handleModalListClick}>
            {items.map((item, index) => {
              const isLatest = index === 0
              const isBackersOnly = item.visibility === "backers"
              const expanded = expandedIds.has(item.id)
              const bodyId = `update-modal-body-${item.id}`

              return (
                <li key={item.id} className="min-w-0 py-5 first:pt-2 last:pb-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm text-muted tabular-nums">{item.publishedAtLabel}</span>
                    {isLatest && <Badge tone="brand">Mới nhất</Badge>}
                    {isBackersOnly && (
                      <Badge tone="brand" wrap icon={<LockIcon width={16} height={16} />}>
                        {item.locked ? "Chỉ dành cho người ủng hộ" : "Dành cho người ủng hộ"}
                      </Badge>
                    )}
                  </div>

                  <h3 className="mt-1.5 text-h3 break-words">
                    <a
                      href={`#${item.anchor}`}
                      onClick={() => handleOpenChange(false)}
                      className="text-fg hover:text-primary hover:underline"
                    >
                      {item.title}
                    </a>
                  </h3>

                  {item.locked ? (
                    item.renderedBody
                  ) : item.renderedBody ? (
                    <div className="mt-3">
                      <div
                        id={bodyId}
                        data-update-modal-body
                        data-collapsed={item.isLongBody && !expanded ? "true" : "false"}
                        className={clsx(item.isLongBody && !expanded && "line-clamp-4 overflow-hidden")}
                      >
                        {item.renderedBody}
                      </div>
                      {item.isLongBody && (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={bodyId}
                          onClick={() => toggleExpanded(item.id)}
                          className="mt-2 inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary hover:underline"
                        >
                          {expanded ? "Thu gọn" : "Đọc thêm"}
                        </button>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>

          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Đóng
              </Button>
            </DialogClose>
            <Link
              href={updatesHubHref}
              onClick={() => handleOpenChange(false)}
              className={buttonClass({ variant: "secondary", size: "md" })}
            >
              Trang hành trình &amp; cập nhật
            </Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
