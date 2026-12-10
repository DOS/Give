import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/**
 * A card (DESIGN.md 2.4 & 5): raised fill (`bg-raised`), 1px `border`, 6px radius (`rounded-md`),
 * no shadow, 24px padding on desktop and 16px on phones.
 */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card" className={cn("card p-4 sm:p-6", className)} {...props} />
}

/** Top heading block inside a `Card` (8px gap between title and description per DESIGN.md 2.4). */
export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("flex min-w-0 flex-col gap-2", className)} {...props} />
}

/** Semantic heading inside `CardHeader` (H3 scale per DESIGN.md 3; override heading level via `as`). */
export function CardTitle({
  as: Heading = "h3",
  className,
  ...props
}: ComponentProps<"h3"> & { as?: "h2" | "h3" | "h4" }) {
  return <Heading data-slot="card-title" className={cn("text-h3 text-fg", className)} {...props} />
}

/** Secondary metadata or one-line subtitle inside `CardHeader`. */
export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p data-slot="card-description" className={cn("text-sm text-muted", className)} {...props} />
}

/** Main body region inside a `Card` (16px top rhythm when preceded by `CardHeader`). */
export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="card-content" className={cn("min-w-0 [[data-slot=card-header]+&]:mt-4", className)} {...props} />
  )
}

/** Action or meta row at the bottom of a `Card` (16px top rhythm, 12px gap per DESIGN.md 2.4). */
export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-footer" className={cn("mt-4 flex flex-wrap items-center gap-3", className)} {...props} />
}
