"use client"

import { useEffect, useState } from "react"

import { Button } from "@/components/ui/Button"
import { SparkIcon } from "@/components/ui/icons"
import type { DemoStorySection } from "@/lib/demo-campaign-shared"
import { cn } from "@/lib/utils"

export interface DemoStoryPanelProps {
  isBack: boolean
  sections: readonly DemoStorySection[]
  onOpenSimulator?: () => void
}

const FOCUS_RING = [
  "outline-none focus:outline-none",
  "focus-visible:outline-solid",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
] as const

/**
 * Kickstarter-inspired long-form campaign story with a desktop Sticky TOC
 * (`lg:sticky lg:top-24`) and active-section highlighting via IntersectionObserver
 * (DOS/Give#984).
 */
export function DemoStoryPanel({ isBack, sections, onOpenSimulator }: DemoStoryPanelProps) {
  const firstId = sections[0]?.id ?? ""
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const activeId = selectedId && sections.some((section) => section.id === selectedId) ? selectedId : firstId

  useEffect(() => {
    if (sections.length === 0 || typeof IntersectionObserver === "undefined") return

    const elements = sections
      .map((section) => document.getElementById(`story-${section.id}`))
      .filter((el): el is HTMLElement => el !== null)

    if (elements.length === 0) return

    const visibleMap = new Map<string, number>()

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const sectionId = entry.target.id.replace(/^story-/, "")
          if (entry.isIntersecting) {
            visibleMap.set(sectionId, entry.boundingClientRect.top)
          } else {
            visibleMap.delete(sectionId)
          }
        }

        if (visibleMap.size > 0) {
          const topMost = [...visibleMap.entries()].sort((a, b) => a[1] - b[1])[0]
          if (topMost) setSelectedId(topMost[0])
        }
      },
      {
        rootMargin: "-96px 0px -60% 0px",
        threshold: [0, 0.25, 0.5],
      }
    )

    for (const el of elements) observer.observe(el)
    return () => observer.disconnect()
  }, [sections])

  const activeLinkClass = isBack
    ? "border-accent text-accent font-semibold"
    : "border-primary text-primary font-semibold"
  const quoteBorderClass = isBack ? "border-accent" : "border-primary"

  return (
    <div data-demo-story-panel className="min-w-0">
      {/* Mobile collapsible Table of Contents */}
      <details className="mb-6 rounded-md bg-surface lg:hidden">
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-4 py-2 text-sm font-semibold text-fg",
            FOCUS_RING
          )}
        >
          <span>Mục lục câu chuyện ({sections.length} phần)</span>
          <span className="text-sm font-normal text-muted">Mở</span>
        </summary>
        <nav aria-label="Mục lục câu chuyện dự án trên di động" className="border-t border-border px-2 py-2">
          <ol className="space-y-1">
            {sections.map((section, index) => {
              const isActive = activeId === section.id
              return (
                <li key={section.id}>
                  <a
                    href={`#story-${section.id}`}
                    aria-current={isActive ? "location" : undefined}
                    onClick={() => setSelectedId(section.id)}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded px-3 py-2 text-sm transition-colors duration-150 motion-reduce:transition-none",
                      FOCUS_RING,
                      isActive ? "bg-raised font-semibold text-fg" : "text-muted hover:text-fg"
                    )}
                  >
                    <span className="text-muted tabular-nums">{index + 1}.</span>
                    <span>{section.tocLabel}</span>
                  </a>
                </li>
              )
            })}
          </ol>
        </nav>
      </details>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Desktop Sticky TOC (3/12) */}
        <aside data-demo-story-toc className="hidden min-w-0 lg:sticky lg:top-24 lg:col-span-3 lg:block lg:self-start">
          <nav aria-label="Mục lục câu chuyện dự án" className="space-y-4">
            <p className="text-sm font-semibold text-muted">Mục lục câu chuyện</p>
            <ol className="border-l border-border">
              {sections.map((section, index) => {
                const isActive = activeId === section.id
                return (
                  <li key={section.id}>
                    <a
                      href={`#story-${section.id}`}
                      data-demo-toc-link={section.id}
                      aria-current={isActive ? "location" : undefined}
                      onClick={() => setSelectedId(section.id)}
                      className={cn(
                        "-ml-px flex min-h-11 items-center gap-2 border-l-2 py-2 pr-2 pl-3 text-sm transition-colors duration-150 motion-reduce:transition-none",
                        FOCUS_RING,
                        isActive ? activeLinkClass : "border-transparent text-muted hover:border-border hover:text-fg"
                      )}
                    >
                      <span className="shrink-0 tabular-nums">{index + 1}.</span>
                      <span className="min-w-0">{section.tocLabel}</span>
                    </a>
                  </li>
                )
              })}
            </ol>

            {onOpenSimulator && (
              <div className="pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  full
                  data-demo-story-simulator-cta
                  onClick={onOpenSimulator}
                >
                  {isBack ? "Chọn gói quà tri ân" : "Thử đối ứng 1:1 & VietQR"}
                </Button>
              </div>
            )}
          </nav>
        </aside>

        {/* Long-form Story Prose (9/12) */}
        <div className="min-w-0 space-y-10 lg:col-span-9">
          {sections.map((section) => (
            <section
              key={section.id}
              id={`story-${section.id}`}
              data-demo-story-section={section.id}
              className="scroll-mt-24 space-y-4 border-b border-border pb-8 last:border-b-0 last:pb-0"
            >
              <h3 className="text-h3 text-fg">{section.heading}</h3>

              <div className="space-y-4">
                {section.paragraphs.map((paragraph, index) => (
                  <p key={`${section.id}-p-${index}`} className="max-w-[68ch] text-base leading-relaxed text-fg">
                    {paragraph}
                  </p>
                ))}
              </div>

              {section.highlights && section.highlights.length > 0 && (
                <dl className="grid gap-3 pt-2 sm:grid-cols-3">
                  {section.highlights.map((item) => (
                    <div key={`${section.id}-${item.label}`} className="min-w-0 rounded-md bg-surface p-4">
                      <dt className="text-sm text-muted">{item.label}</dt>
                      <dd className="mt-1 text-base font-bold text-fg tabular-nums">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {section.quote && (
                <blockquote
                  className={cn(
                    "max-w-[68ch] rounded-md border-l-2 bg-surface p-4 text-base text-fg",
                    quoteBorderClass
                  )}
                >
                  <p className="leading-relaxed">&ldquo;{section.quote.text}&rdquo;</p>
                  <footer className="mt-2 text-sm font-medium text-muted">— {section.quote.attribution}</footer>
                </blockquote>
              )}
            </section>
          ))}

          {onOpenSimulator && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-md bg-surface p-4 sm:p-6">
              <div className="min-w-0 space-y-1">
                <p className="flex items-center gap-2 text-base font-semibold text-fg">
                  <SparkIcon
                    width={16}
                    height={16}
                    className={cn("shrink-0", isBack ? "text-accent" : "text-primary")}
                  />
                  <span>
                    {isBack
                      ? "Muốn xem quyền lợi từng gói quà tri ân và mô phỏng đối soát?"
                      : "Muốn thử mô phỏng đối soát & tài trợ đối ứng 1:1 ngay?"}
                  </span>
                </p>
                <p className="max-w-[68ch] text-sm text-muted">
                  Trải nghiệm toàn bộ luồng chuyển khoản minh họa, mã QR không quét thanh toán và sổ cái tức thì chỉ với
                  1 cú bấm.
                </p>
              </div>
              <Button type="button" variant="primary" size="md" onClick={onOpenSimulator}>
                {isBack ? "Mở gói quà & mô phỏng" : "Mở mô phỏng 1:1 & VietQR"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
