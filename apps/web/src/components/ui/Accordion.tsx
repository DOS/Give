"use client"

import { Accordion as AccordionPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { ChevronDownIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Accessible disclosure accordion built on Radix UI `Accordion` (DESIGN.md 4, 6 & 10;
 * modern-web-guidance `accessibility` & `animate-element-entry-exit`).
 *
 * Unlike `<details>/<summary>`, Radix wraps each trigger button inside a semantic
 * heading (`AccordionPrimitive.Header`), preserving heading hierarchy and full
 * WAI-ARIA keyboard navigation (`Enter`, `Space`, `ArrowUp`, `ArrowDown`, `Home`, `End`).
 */
export function Accordion({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Root>) {
  return <AccordionPrimitive.Root data-slot="accordion" className={cn("min-w-0", className)} {...props} />
}

/** One bordered row inside an `Accordion`. */
export function AccordionItem({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn("border-b border-border last:border-b-0", className)}
      {...props}
    />
  )
}

/**
 * 44px-minimum interactive disclosure header (`min-h-11`) wrapped in a semantic
 * heading (`h3` by default; override via `headingLevel` to keep page heading
 * order sequential). Uses DESIGN.md's inset 2px `primary` focus ring and 150ms
 * color transition.
 */
export function AccordionTrigger({
  className,
  children,
  headingLevel = "h3",
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger> & {
  headingLevel?: "h2" | "h3" | "h4"
}) {
  const Heading = headingLevel

  return (
    <AccordionPrimitive.Header data-slot="accordion-header" asChild className="flex">
      <Heading className="m-0 flex min-w-0">
        <AccordionPrimitive.Trigger
          data-slot="accordion-trigger"
          className={cn(
            "flex min-h-11 w-full flex-1 cursor-pointer items-center justify-between gap-4 rounded py-3 text-left text-base font-semibold text-fg transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none [&[data-state=open]>svg]:rotate-180",
            className
          )}
          {...props}
        >
          {children}
          <ChevronDownIcon
            width={20}
            height={20}
            className="shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none"
          />
        </AccordionPrimitive.Trigger>
      </Heading>
    </AccordionPrimitive.Header>
  )
}

/**
 * Accordion disclosure panel with opacity-only 150ms entry motion (`starting:opacity-0`,
 * `DESIGN.md` Section 10) and `prefers-reduced-motion` safety.
 *
 * Pass `forceMount` when closed answers must stay in the SSR HTML for SEO
 * crawlability and print output (`data-[state=closed]:hidden` keeps closed panels
 * out of visual layout, tab order, and screen readers while `print:block` reveals
 * them on paper).
 */
export function AccordionContent({ className, children, ...props }: ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content
      data-slot="accordion-content"
      className={cn(
        "overflow-hidden text-base text-fg opacity-100 transition-opacity duration-150 ease-out data-[state=closed]:hidden data-[state=closed]:opacity-0 motion-reduce:transition-none starting:opacity-0 print:block print:opacity-100"
      )}
      {...props}
    >
      <div className={cn("pt-1 pb-4", className)}>{children}</div>
    </AccordionPrimitive.Content>
  )
}
