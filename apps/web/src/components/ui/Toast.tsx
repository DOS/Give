"use client"

import { cva, type VariantProps } from "class-variance-authority"
import { Toast as ToastPrimitive } from "radix-ui"
import { useSyncExternalStore, type ComponentProps } from "react"

import { CloseIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

export type ToastTone = "neutral" | "success" | "danger"

export const MAX_TOASTS = 3
export const DEFAULT_TOAST_DURATION = 3500

export interface ToastOptions {
  title: string
  description?: string
  tone?: ToastTone
  /** Auto-dismiss duration in ms (defaults to 3500; Radix pauses on hover/focus). */
  duration?: number
}

export interface ToastRecord {
  id: string
  title: string
  description?: string
  tone: ToastTone
  duration: number
  open: boolean
}

const EMPTY_TOASTS: readonly ToastRecord[] = []

let toasts: readonly ToastRecord[] = EMPTY_TOASTS
let nextToastId = 0
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

/**
 * Publishes a transient non-critical toast notification to the global `<Toaster />`.
 * Keeps at most `MAX_TOASTS` (3) visible stacked toasts at once.
 */
export function toast(options: ToastOptions): string {
  const id = `toast-${++nextToastId}`
  const record: ToastRecord = {
    id,
    title: options.title,
    description: options.description,
    tone: options.tone ?? "neutral",
    duration: options.duration ?? DEFAULT_TOAST_DURATION,
    open: true,
  }
  toasts = [...toasts, record].slice(-MAX_TOASTS)
  emit()
  return id
}

/** Dismisses a single toast by id. */
export function dismissToast(id: string): void {
  const next = toasts.filter((item) => item.id !== id)
  if (next.length === toasts.length) return
  toasts = next.length > 0 ? next : EMPTY_TOASTS
  emit()
}

/** Clears all active toasts (useful on route transitions and in tests). */
export function clearToasts(): void {
  if (toasts.length === 0) return
  toasts = EMPTY_TOASTS
  emit()
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getToastsSnapshot(): readonly ToastRecord[] {
  return toasts
}

function getServerToastsSnapshot(): readonly ToastRecord[] {
  return EMPTY_TOASTS
}

export function useToasts(): readonly ToastRecord[] {
  return useSyncExternalStore(subscribeToasts, getToastsSnapshot, getServerToastsSnapshot)
}

/**
 * Radix Toast Provider configured with Give defaults:
 * 3500ms auto-dismiss (paused automatically while hovered or keyboard-focused)
 * and Vietnamese region label for screen readers.
 */
export function ToastProvider({
  duration = DEFAULT_TOAST_DURATION,
  label = "Thông báo",
  swipeDirection = "right",
  ...props
}: ComponentProps<typeof ToastPrimitive.Provider>) {
  return (
    <ToastPrimitive.Provider
      data-slot="toast-provider"
      duration={duration}
      label={label}
      swipeDirection={swipeDirection}
      {...props}
    />
  )
}

/**
 * Fixed viewport positioned clear of the mobile action bar (`MobileActionBar`)
 * and bottom-right on desktop (`sm:bottom-6 sm:right-6`), hidden in print.
 */
export function ToastViewport({ className, ...props }: ComponentProps<typeof ToastPrimitive.Viewport>) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className={cn(
        "pointer-events-none fixed inset-x-4 bottom-[calc(88px+env(safe-area-inset-bottom))] z-50 flex max-h-[calc(100dvh-6rem)] flex-col gap-2 outline-none",
        "sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96 sm:max-w-[calc(100vw-3rem)] print:hidden",
        className
      )}
      {...props}
    />
  )
}

/**
 * Floating toast surface variants (DESIGN.md v2 Sections 4, 5, 6 & 10):
 * - Raised surface (`bg-raised`), 1px tone-aware border, `shadow-float`, 6px radius.
 * - Discrete 150ms `@starting-style` + `allow-discrete` motion respecting `prefers-reduced-motion`.
 */
export const toastVariants = cva(
  [
    "toast-surface",
    "group pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-md border bg-raised p-4 pr-11 text-fg opacity-100 shadow-float transition-opacity duration-150 ease-out data-[state=closed]:opacity-0 motion-reduce:transition-none starting:opacity-0",
    "[transition-behavior:allow-discrete]",
    "motion-reduce:animate-none",
  ],
  {
    variants: {
      tone: {
        neutral: "border-border",
        success: "border-primary",
        danger: "border-danger",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
)

export type ToastVariantProps = VariantProps<typeof toastVariants>

export function Toast({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<typeof ToastPrimitive.Root> & { tone?: ToastTone }) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      data-tone={tone}
      className={cn(toastVariants({ tone }), className)}
      {...props}
    />
  )
}

export function ToastTitle({ className, ...props }: ComponentProps<typeof ToastPrimitive.Title>) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn("text-sm font-semibold break-words text-fg", className)}
      {...props}
    />
  )
}

export function ToastDescription({ className, ...props }: ComponentProps<typeof ToastPrimitive.Description>) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("mt-1 text-sm break-words text-muted", className)}
      {...props}
    />
  )
}

export function ToastAction({ className, ...props }: ComponentProps<typeof ToastPrimitive.Action>) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      className={cn(
        "inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded border border-border bg-bg px-3 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

export function ToastClose({
  className,
  "aria-label": ariaLabel = "Đóng thông báo",
  ...props
}: ComponentProps<typeof ToastPrimitive.Close>) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label={ariaLabel}
      className={cn(
        "absolute top-2 right-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded text-muted transition-colors duration-150",
        "before:absolute before:top-1/2 before:left-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']",
        "hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
        className
      )}
      {...props}
    >
      <CloseIcon width={16} height={16} />
    </ToastPrimitive.Close>
  )
}
