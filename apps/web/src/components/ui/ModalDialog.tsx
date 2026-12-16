"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"

import {
  DIALOG_CLOSE_BUTTON_CLASS,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { CloseIcon } from "@/components/ui/icons"

/**
 * Accessible modal dialog built on the shared Radix/shadcn `Dialog` primitive.
 *
 * Delegates portal rendering, Escape/backdrop dismiss, focus trapping, scroll
 * containment, and focus restoration to `Dialog`, while preserving the stable
 * `{ open, onClose, titleId, title, returnFocusRef, children }` API.
 */
export function ModalDialog({
  open,
  onClose,
  titleId,
  title,
  returnFocusRef,
  children,
}: {
  open: boolean
  onClose: () => void
  titleId: string
  title: string
  returnFocusRef?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const wasOpenRef = useRef(false)
  const [contentMounted, setContentMounted] = useState(false)
  const handleContentRef = useCallback((node: HTMLDivElement | null) => {
    setContentMounted(node !== null)
  }, [])

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false
      returnFocusRef?.current?.focus()
    }
  }, [open, returnFocusRef])

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
    >
      {(open || contentMounted) && (
        <DialogContent
          ref={handleContentRef}
          showCloseButton={false}
          aria-labelledby={titleId}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (returnFocusRef?.current) {
              event.preventDefault()
              returnFocusRef.current.focus()
            }
          }}
        >
          <DialogHeader className="flex-row items-center justify-between gap-4">
            <DialogTitle id={titleId}>{title}</DialogTitle>
            <DialogClose aria-label="Đóng" className={DIALOG_CLOSE_BUTTON_CLASS}>
              <CloseIcon width={24} height={24} />
            </DialogClose>
          </DialogHeader>
          {children}
        </DialogContent>
      )}
    </Dialog>
  )
}
