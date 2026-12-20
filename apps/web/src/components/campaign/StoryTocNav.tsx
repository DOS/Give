"use client"

import clsx from "clsx"
import { useEffect, useState } from "react"

import type { StoryTocItem } from "@/lib/story-toc"

/** Vertical offset matching `scroll-mt-28` (112px: 64px header + 45px sticky tab bar). */
const STICKY_OFFSET_PX = 112
/** Extra grace margin below the sticky offset when resolving the active passed heading. */
const ACTIVE_TOP_THRESHOLD_PX = 140

/**
 * Desktop sticky left Table of Contents for long campaign stories (Kickstarter pattern).
 * Uses `IntersectionObserver` to track the active heading with zero scroll-listener
 * jank, and respects `prefers-reduced-motion` (`motion-reduce:transition-none`).
 */
export function StoryTocNav({ items }: { items: readonly StoryTocItem[] }) {
  const firstId = items[0]?.id ?? null
  const [activeId, setActiveId] = useState<string | null>(firstId)
  const currentActiveId = activeId && items.some((item) => item.id === activeId) ? activeId : firstId

  useEffect(() => {
    if (items.length === 0 || typeof IntersectionObserver === "undefined") return

    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null)
    if (elements.length === 0) return

    const visibleIds = new Set<string>()

    const resolveActive = () => {
      if (visibleIds.size > 0) {
        for (const item of items) {
          if (visibleIds.has(item.id)) {
            setActiveId(item.id)
            return
          }
        }
      }
      // When reading between two headings, keep the latest heading scrolled past the sticky offset active.
      let passedId = items[0]?.id ?? null
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= ACTIVE_TOP_THRESHOLD_PX) {
          passedId = el.id
        } else {
          break
        }
      }
      setActiveId(passedId)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleIds.add(entry.target.id)
          } else {
            visibleIds.delete(entry.target.id)
          }
        }
        resolveActive()
      },
      {
        rootMargin: `-${STICKY_OFFSET_PX}px 0px -65% 0px`,
        threshold: [0, 1],
      }
    )

    for (const el of elements) {
      observer.observe(el)
    }

    return () => {
      observer.disconnect()
    }
  }, [items])

  if (items.length < 2) return null

  return (
    <nav
      aria-label="Mục lục câu chuyện"
      data-slot="story-toc"
      className="hidden min-w-0 lg:sticky lg:top-32 lg:block lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto lg:pr-2 print:hidden"
    >
      <p className="mb-3 text-sm font-semibold text-muted">Nội dung</p>
      <ol className="space-y-1 border-l border-border">
        {items.map((item) => {
          const isActive = currentActiveId === item.id
          return (
            <li key={item.id} className="min-w-0">
              <a
                href={`#${item.id}`}
                aria-current={isActive ? "location" : undefined}
                onClick={() => setActiveId(item.id)}
                className={clsx(
                  "-ml-px block rounded-r border-l-2 py-1.5 text-sm leading-snug break-words transition-colors duration-150",
                  "motion-reduce:transition-none",
                  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  item.level === 3 ? "pl-5" : "pl-3",
                  isActive
                    ? "border-primary font-semibold text-primary"
                    : "border-transparent text-muted hover:border-border hover:text-fg"
                )}
              >
                {item.text}
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
