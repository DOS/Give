"use client"

import clsx from "clsx"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { CurrentTabInView } from "@/components/ui/CurrentTabInView"
import { ShieldIcon } from "@/components/ui/icons"
import { TabNav } from "@/components/ui/Tabs"

export interface AdminNavLink {
  href: string
  label: string
  /** Pending items awaiting action in this section; omitted visually when 0 or unavailable. */
  count?: number | null
}

export interface AdminNavGroup {
  id: "urgent" | "money" | "system"
  label: string
  links: readonly AdminNavLink[]
}

function formatNavCount(count: number | null | undefined, cap: boolean): { display: string; exact: number } | null {
  if (count == null || !Number.isFinite(count)) return null
  const exact = Math.trunc(count)
  if (exact <= 0) return null
  return { display: cap && exact > 99 ? "99+" : String(exact), exact }
}

/**
 * The admin section's navigation (DESIGN.md 8): a 3-cluster grouped side list
 * from 1024px, horizontal `TabNav` below; the current page follows the URL.
 * Queues with `count === 0` are visually de-emphasized (`text-muted`) so active
 * pending queues (`count > 0`) stand out immediately.
 */
export function AdminNav({ groups }: { groups: readonly AdminNavGroup[] }) {
  const pathname = usePathname()
  const visibleGroups = groups.filter((group) => group.links.length > 0)
  const flatItems = visibleGroups.flatMap((group) =>
    group.links.map((link) => ({
      ...link,
      countLabel: "mục chờ xử lý",
      current: isCurrent(pathname, link.href),
    }))
  )

  return (
    <div className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain">
      <p className="flex items-center gap-2 text-sm font-medium text-muted lg:mb-4 lg:px-3">
        <ShieldIcon width={20} height={20} />
        Quản trị Give
      </p>

      <CurrentTabInView>
        <TabNav label="Trang quản trị" items={flatItems} capCount className="lg:hidden" />
      </CurrentTabInView>

      <nav aria-label="Trang quản trị" className="hidden lg:block">
        <div className="space-y-6">
          {visibleGroups.map((group) => {
            const headingId = `admin-nav-group-${group.id}`
            return (
              <div key={group.id} data-nav-group={group.id}>
                <p id={headingId} className="mb-1 px-3 text-sm font-semibold text-muted">
                  {group.label}
                </p>
                <ul aria-labelledby={headingId} className="space-y-1">
                  {group.links.map((link) => {
                    const current = isCurrent(pathname, link.href)
                    const formatted = formatNavCount(link.count, true)
                    const isZeroQueue = !current && link.count === 0
                    const hasActiveQueue = !current && formatted !== null

                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          aria-current={current ? "page" : undefined}
                          data-empty-queue={isZeroQueue ? "true" : undefined}
                          className={clsx(
                            "flex min-h-11 items-center justify-between gap-2 rounded px-3 text-base transition-colors duration-150 motion-reduce:transition-none",
                            "outline-none focus:outline-none",
                            "focus-visible:outline-solid",
                            "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary",
                            current
                              ? "bg-primary-soft font-semibold text-primary"
                              : hasActiveQueue
                                ? "font-semibold text-fg hover:bg-surface"
                                : isZeroQueue
                                  ? "text-muted hover:bg-surface hover:text-fg"
                                  : "text-fg hover:bg-surface"
                          )}
                        >
                          <span className="min-w-0 truncate">{link.label}</span>
                          {formatted && (
                            <>
                              <span
                                aria-hidden="true"
                                className={clsx(
                                  "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-2 text-xs font-semibold tabular-nums",
                                  current ? "bg-primary text-primary-fg" : "bg-warning-soft text-warning"
                                )}
                              >
                                {formatted.display}
                              </span>
                              <span className="sr-only"> ({formatted.exact} mục chờ xử lý)</span>
                            </>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </div>
      </nav>
    </div>
  )
}

/**
 * The tab of the page, or of the page a sub-page belongs to (/admin/refunds/[id]
 * under "Hoàn tiền"). "/admin" itself matches only exactly.
 */
export function isCurrent(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`))
}
