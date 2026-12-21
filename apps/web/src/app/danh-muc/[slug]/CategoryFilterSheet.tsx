"use client"

import Link from "next/link"
import { useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/Dialog"
import { CheckIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

const TRIGGER_BASE_CLASS =
  "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded border px-3 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none"

const TRIGGER_IDLE_CLASS = "border-border bg-raised text-fg hover:bg-surface"
const TRIGGER_ACTIVE_CLASS = "border-primary bg-primary-soft text-primary hover:bg-primary-soft"

const SHEET_OVERLAY_CLASS = "max-md:items-end max-md:p-0"
const SHEET_CONTENT_CLASS =
  "max-md:max-h-[88dvh] max-md:max-w-none max-md:rounded-t-md max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]"

const OPTION_CARD_BASE_CLASS =
  "flex min-h-11 items-center justify-between gap-2 rounded border px-3 text-sm transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none"

const LIST_OPTION_BASE_CLASS =
  "flex min-h-11 items-center gap-3 rounded px-2 text-sm transition-colors duration-150 focus-visible:-outline-offset-4 motion-reduce:transition-none"

function SlidersIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="currentColor" />
      <circle cx="15" cy="12" r="2" fill="currentColor" />
      <circle cx="10" cy="18" r="2" fill="currentColor" />
    </svg>
  )
}

export interface CategoryFilterSheetOption {
  href: string
  label: string
  current: boolean
}

export interface CategoryFilterSheetProps {
  /** Provided only when `category.applies_to === "both"`. */
  typeOptions?: readonly CategoryFilterSheetOption[] | null
  statusOptions: readonly CategoryFilterSheetOption[]
  sortOptions: readonly CategoryFilterSheetOption[]
  activeCount: number
  resetHref: string
  description: string
  countText: string | null
  defaultOpen?: boolean
}

/**
 * Mobile `< 768px` filter & sort Bottom Sheet for `/danh-muc/[slug]` built on
 * `@/components/ui/Dialog` (matching `ExploreFilterSheet` / `OrganizerFilterSheet`,
 * DESIGN.md v2 Sections 6 & 8, DOS/Give#1075). Accepts pre-computed option
 * links from the server page so zero server data modules enter the client bundle.
 */
export function CategoryFilterSheet({
  typeOptions,
  statusOptions,
  sortOptions,
  activeCount,
  resetHref,
  description,
  countText,
  defaultOpen = false,
}: CategoryFilterSheetProps) {
  const [open, setOpen] = useState(defaultOpen)
  const hasTypeOptions = Boolean(typeOptions && typeOptions.length > 0)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        type="button"
        data-category-filter-trigger
        className={cn(TRIGGER_BASE_CLASS, activeCount > 0 ? TRIGGER_ACTIVE_CLASS : TRIGGER_IDLE_CLASS)}
      >
        <SlidersIcon />
        <span>Bộ lọc</span>
        {activeCount > 0 && (
          <span data-category-filter-count className="tabular-nums">
            ({activeCount})
          </span>
        )}
      </DialogTrigger>

      <DialogContent overlayClassName={SHEET_OVERLAY_CLASS} className={SHEET_CONTENT_CLASS}>
        <DialogHeader className="pr-10">
          <DialogTitle className="text-h3">Bộ lọc &amp; sắp xếp</DialogTitle>
          <DialogDescription className="tabular-nums">{description}</DialogDescription>
        </DialogHeader>

        {hasTypeOptions && typeOptions && (
          <section aria-labelledby="category-sheet-type-heading" className="mt-6">
            <h3 id="category-sheet-type-heading" className="text-sm font-semibold text-fg">
              Loại chiến dịch
            </h3>
            <ul className="mt-2 space-y-1">
              {typeOptions.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={item.current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      LIST_OPTION_BASE_CLASS,
                      item.current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
                    )}
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center">
                      {item.current && <CheckIcon width={16} height={16} />}
                    </span>
                    <span>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="category-sheet-status-heading" className="mt-6">
          <h3 id="category-sheet-status-heading" className="text-sm font-semibold text-fg">
            Trạng thái
          </h3>
          <ul className="mt-2 grid grid-cols-2 gap-2">
            {statusOptions.map((item) => (
              <li key={item.href} className="min-w-0">
                <Link
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    OPTION_CARD_BASE_CLASS,
                    item.current
                      ? "border-primary bg-primary-soft font-semibold text-primary"
                      : "border-border bg-bg text-fg hover:bg-surface"
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  {item.current && <CheckIcon width={16} height={16} className="shrink-0" />}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="category-sheet-sort-heading" className="mt-6">
          <h3 id="category-sheet-sort-heading" className="text-sm font-semibold text-fg">
            Sắp xếp
          </h3>
          <ul className="mt-2 space-y-1">
            {sortOptions.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    LIST_OPTION_BASE_CLASS,
                    item.current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
                  )}
                >
                  <span className="inline-flex size-5 shrink-0 items-center justify-center">
                    {item.current && <CheckIcon width={16} height={16} />}
                  </span>
                  <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <DialogFooter className="mt-6 border-t border-border pt-4">
          {activeCount > 0 && (
            <Link
              href={resetHref}
              onClick={() => setOpen(false)}
              className={buttonClass({ variant: "secondary", full: true })}
            >
              Xoá tất cả
            </Link>
          )}
          <DialogClose asChild>
            <button
              type="button"
              className={buttonClass({ variant: activeCount > 0 ? "primary" : "secondary", full: true })}
            >
              {countText ? `Xem ${countText}` : "Đóng bộ lọc"}
            </button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
