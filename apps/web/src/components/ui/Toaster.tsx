"use client"

import { AlertCircleIcon, CheckIcon } from "@/components/ui/icons"
import {
  dismissToast,
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  useToasts,
  type ToastTone,
} from "@/components/ui/Toast"

function ToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === "success") {
    return <CheckIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
  }
  if (tone === "danger") {
    return <AlertCircleIcon width={20} height={20} className="mt-0.5 shrink-0 text-danger" />
  }
  return null
}

/**
 * Global Radix Toast region mounted once in the root layout (`app/layout.tsx`).
 * Renders stacked notifications published via `toast(...)` with accessible
 * keyboard dismissal, swipe-to-dismiss, hover/focus pause, and mobile safe-area
 * clearance above `MobileActionBar`.
 */
export function Toaster() {
  const items = useToasts()

  return (
    <ToastProvider>
      {items.map((item) => (
        <Toast
          key={item.id}
          open={item.open}
          duration={item.duration}
          tone={item.tone}
          type={item.tone === "danger" ? "foreground" : "background"}
          onOpenChange={(open) => {
            if (!open) dismissToast(item.id)
          }}
        >
          <ToneIcon tone={item.tone} />
          <div className="min-w-0 flex-1">
            <ToastTitle>{item.title}</ToastTitle>
            {item.description && <ToastDescription>{item.description}</ToastDescription>}
          </div>
          <ToastClose />
        </Toast>
      ))}
      <ToastViewport />
    </ToastProvider>
  )
}
