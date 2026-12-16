"use client"

import { useEffect, useRef, useSyncExternalStore, type ComponentProps } from "react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { CloseIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Shared 44px close button styling for dialogs and lightboxes (DESIGN.md 5 & 6):
 * 4px radius, semantic surface hover, and inset keyboard focus ring.
 */
export const DIALOG_CLOSE_BUTTON_CLASS =
  "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4"

/**
 * Accessible modal dialog root built on Radix UI Dialog (shadcn/ui pattern).
 */
export function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

export function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

const emptySubscribe = () => () => {}

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

export function DialogPortal({ container, ...props }: ComponentProps<typeof DialogPrimitive.Portal>) {
  const isClient = useIsClient()
  const targetContainer = container ?? (isClient ? document.body : undefined)
  return <DialogPrimitive.Portal data-slot="dialog-portal" container={targetContainer} {...props} />
}

export function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

/**
 * Scrim backdrop behind modal dialogs.
 *
 * Applies `overflow-hidden` and `overscroll-contain` so scroll gestures over the
 * backdrop do not chain to the underlying page, and uses a 150ms opacity-only
 * entry transition via `@starting-style` (`starting:opacity-0`) per DESIGN.md 10.
 */
export function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "dialog-overlay",
        "fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-scrim p-4 text-left opacity-100 transition-opacity duration-150 ease-out data-[state=closed]:opacity-0 motion-reduce:transition-none starting:opacity-0",
        "max-sm:items-end max-sm:p-0",
        "[transition-behavior:allow-discrete]",
        "motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  )
}

/**
 * Floating modal dialog surface rendered in a portal inside `DialogOverlay`.
 *
 * Styled strictly with Give semantic tokens (`bg-raised`, `border-border`,
 * `shadow-float`, 6px radius), responsive `max-sm:` mobile Bottom Sheet geometry,
 * and discrete top-layer entry/exit motion (DESIGN.md v2 Sections 6 & 10).
 */
export function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeLabel = "Đóng",
  overlayClassName,
  ref: forwardedRef,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  closeLabel?: string
  overlayClassName?: string
}) {
  const internalRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.target !== document) return
      const content = internalRef.current
      const active = document.activeElement
      if (!content || !(active instanceof HTMLElement) || !content.contains(active)) return
      const relayed = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        bubbles: true,
        cancelable: true,
      })
      active.dispatchEvent(relayed)
      if (relayed.defaultPrevented) event.preventDefault()
    }

    document.addEventListener("keydown", onDocumentKeyDown)
    return () => document.removeEventListener("keydown", onDocumentKeyDown)
  }, [])

  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName}>
        <DialogPrimitive.Content
          ref={(node) => {
            internalRef.current = node
            if (typeof forwardedRef === "function") {
              forwardedRef(node)
            } else if (forwardedRef) {
              forwardedRef.current = node
            }
          }}
          data-slot="dialog-content"
          aria-modal="true"
          className={cn(
            "dialog-content",
            "relative max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-md border border-border bg-raised p-4 text-left text-fg opacity-100 shadow-float transition-opacity duration-150 ease-out focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary data-[state=closed]:opacity-0 motion-reduce:transition-none sm:p-6 starting:opacity-0",
            "max-sm:max-h-[88dvh] max-sm:max-w-none",
            "max-sm:rounded-t-md max-sm:rounded-b-none",
            "max-sm:border-x-0 max-sm:border-b-0",
            "max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]",
            "[transition-behavior:allow-discrete]",
            "motion-reduce:animate-none",
            className
          )}
          {...props}
        >
          <div
            data-slot="dialog-grabber"
            aria-hidden="true"
            className="mx-auto mb-3 h-1 w-10 shrink-0 rounded bg-border sm:hidden print:hidden"
          />
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              aria-label={closeLabel}
              className={cn("absolute top-3 right-3 sm:top-4 sm:right-4", DIALOG_CLOSE_BUTTON_CLASS)}
            >
              <CloseIcon width={24} height={24} />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogOverlay>
    </DialogPortal>
  )
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-2 text-left", className)} {...props} />
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-h2 text-fg", className)} {...props} />
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted", className)}
      {...props}
    />
  )
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-3 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  )
}
