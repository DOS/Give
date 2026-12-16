"use client"

import clsx from "clsx"
import Image from "next/image"
import { ViewTransition, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"

import {
  DIALOG_CLOSE_BUTTON_CLASS,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { CloseIcon } from "@/components/ui/icons"

export interface GalleryPhotoItem {
  id: string
  src: string
  alt: string | null
}

const FIRST_PARTY_PUBLIC_SRC =
  /^\/media\/public\/campaigns\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/

const FIRST_PARTY_PRIVATE_SRC =
  /^\/media\/private\/campaigns\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/

/**
 * Validates that a gallery image URL is strictly a first-party Give media path
 * matching the current visibility mode (public vs preview/private). Never allows
 * external image hosts, protocol-relative URLs, or data/javascript URIs.
 */
export function isSafeGallerySrc(src: string, allowPrivate: boolean): boolean {
  if (FIRST_PARTY_PUBLIC_SRC.test(src)) return !allowPrivate
  if (FIRST_PARTY_PRIVATE_SRC.test(src)) return allowPrivate
  return false
}

const RESERVED_GALLERY_TRANSITION_NAMES = new Set([
  "none",
  "auto",
  "match-element",
  "initial",
  "inherit",
  "unset",
  "revert",
  "revert-layer",
])

function sanitizeGalleryTransitionToken(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!cleaned || RESERVED_GALLERY_TRANSITION_NAMES.has(cleaned.toLowerCase())) return "item"
  return cleaned
}

function sanitizeCustomGalleryIdent(raw: string): string {
  const token = sanitizeGalleryTransitionToken(raw)
  return /^[0-9]/.test(token) || token.startsWith("--") ? `vt-${token}` : token
}

/**
 * Responsive, keyboard-accessible campaign photo gallery with full-view lightbox
 * modal (DOS/Give#356). Renders zero external image hosts and fixed 16:9 tiles
 * to prevent layout shift.
 */
export function CampaignGallery({
  photos,
  campaignTitle,
  campaignSlug,
  viewTransition = true,
  preview = false,
}: {
  photos: readonly GalleryPhotoItem[]
  campaignTitle: string
  /** Optional campaign slug so tile 0 pairs directly with `CampaignCard`'s `campaign-cover-<slug>` morph. */
  campaignSlug?: string
  /** Shared-element ViewTransition morph for primary tile 0 (`false` disables, string overrides). */
  viewTransition?: boolean | string
  /** True on unpublished preview pages (uses unoptimized /media/private URLs). */
  preview?: boolean
}) {
  const validPhotos = useMemo(
    () =>
      photos
        .filter((photo) => typeof photo.id === "string" && photo.id !== "" && isSafeGallerySrc(photo.src, preview))
        .map((photo) => ({
          id: photo.id,
          src: photo.src,
          alt: photo.alt?.trim() || null,
        })),
    [photos, preview]
  )

  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const titleId = useId()

  const photoCount = validPhotos.length
  const safeActiveIndex = activeIndex !== null && activeIndex >= 0 && activeIndex < photoCount ? activeIndex : null
  const isOpen = safeActiveIndex !== null

  const close = useCallback(() => {
    setActiveIndex(null)
  }, [])

  const showPrev = useCallback(() => {
    if (photoCount <= 1) return
    setActiveIndex((prev) => (prev === null ? 0 : (prev - 1 + photoCount) % photoCount))
  }, [photoCount])

  const showNext = useCallback(() => {
    if (photoCount <= 1) return
    setActiveIndex((prev) => (prev === null ? 0 : (prev + 1) % photoCount))
  }, [photoCount])

  useEffect(() => {
    if (!isOpen || photoCount <= 1) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        showPrev()
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        showNext()
      } else if (event.key === "Home") {
        event.preventDefault()
        setActiveIndex(0)
      } else if (event.key === "End") {
        event.preventDefault()
        setActiveIndex(photoCount - 1)
      }
    }

    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [isOpen, photoCount, showPrev, showNext])

  if (photoCount === 0) return null

  const fallbackAlt = (index: number) => `${campaignTitle.trim() || "Chiến dịch"} — ảnh ${index + 1}`
  const activePhoto = safeActiveIndex !== null ? validPhotos[safeActiveIndex]! : null
  const activeAlt = activePhoto && safeActiveIndex !== null ? (activePhoto.alt ?? fallbackAlt(safeActiveIndex)) : ""

  const gridClass = clsx(
    "mt-6 grid grid-cols-1 gap-4 [&>*]:min-w-0",
    photoCount === 2 && "sm:grid-cols-2",
    photoCount >= 3 && "sm:grid-cols-2 lg:grid-cols-3"
  )

  const primaryTransitionName =
    viewTransition === false
      ? null
      : typeof viewTransition === "string" && viewTransition.trim()
        ? sanitizeCustomGalleryIdent(viewTransition)
        : campaignSlug && campaignSlug.trim()
          ? `campaign-cover-${sanitizeGalleryTransitionToken(campaignSlug)}`
          : `campaign-gallery-cover-${sanitizeGalleryTransitionToken(validPhotos[0]!.id)}`

  return (
    <section id="thu-vien-anh" aria-labelledby="gallery-heading" className="scroll-mt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="gallery-heading" className="text-h2">
          Thư viện ảnh
        </h2>
        <p className="text-sm text-muted tabular-nums">{photoCount} ảnh</p>
      </div>

      <ol className={gridClass}>
        {validPhotos.map((photo, index) => {
          const imgAlt = photo.alt ?? fallbackAlt(index)
          const openLabel = photo.alt
            ? `Xem phóng to ảnh ${index + 1}/${photoCount}: ${photo.alt}`
            : `Xem phóng to ảnh ${index + 1}/${photoCount} của ${campaignTitle.trim() || "chiến dịch"}`
          const tileTransitionName = index === 0 ? primaryTransitionName : null
          const tileButton = (
            <button
              type="button"
              aria-label={openLabel}
              data-view-transition={tileTransitionName ?? undefined}
              onClick={(event) => {
                triggerRef.current = event.currentTarget
                setActiveIndex(index)
              }}
              className="group relative block aspect-video w-full cursor-pointer overflow-hidden rounded border border-border bg-surface text-left transition-colors duration-150 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Image
                src={photo.src}
                unoptimized={preview}
                alt={imgAlt}
                fill
                sizes={
                  photoCount === 1
                    ? "(min-width: 1024px) 792px, 100vw"
                    : photoCount === 2
                      ? "(min-width: 1024px) 388px, (min-width: 640px) 50vw, 100vw"
                      : "(min-width: 1024px) 256px, (min-width: 640px) 50vw, 100vw"
                }
                className="object-cover"
              />
            </button>
          )

          return (
            <li key={photo.id} className="min-w-0">
              <figure className="min-w-0">
                {tileTransitionName ? (
                  <ViewTransition name={tileTransitionName} share="give-cover-morph" default="none">
                    {tileButton}
                  </ViewTransition>
                ) : (
                  tileButton
                )}
                {photo.alt && (
                  <figcaption className="mt-2 line-clamp-2 text-sm break-words text-muted">{photo.alt}</figcaption>
                )}
              </figure>
            </li>
          )
        })}
      </ol>

      <Dialog
        open={isOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) close()
        }}
      >
        {activePhoto && safeActiveIndex !== null && (
          <DialogContent
            showCloseButton={false}
            aria-labelledby={titleId}
            aria-describedby={undefined}
            className="flex max-h-[92vh] max-w-4xl flex-col gap-4"
            onCloseAutoFocus={(event) => {
              if (triggerRef.current) {
                event.preventDefault()
                triggerRef.current.focus()
              }
            }}
          >
            <DialogHeader className="flex-row items-center justify-between gap-4">
              <DialogTitle id={titleId} className="text-h3 tabular-nums">
                Ảnh {safeActiveIndex + 1} / {photoCount}
              </DialogTitle>
              <DialogClose aria-label="Đóng" className={DIALOG_CLOSE_BUTTON_CLASS}>
                <CloseIcon width={24} height={24} />
              </DialogClose>
            </DialogHeader>

            <figure className="min-w-0 space-y-3">
              <div className="relative aspect-video max-h-[65vh] w-full overflow-hidden rounded border border-border bg-surface">
                <Image
                  key={activePhoto.id}
                  src={activePhoto.src}
                  unoptimized={preview}
                  alt={activeAlt}
                  fill
                  sizes="(min-width: 1024px) 848px, 100vw"
                  className="object-contain"
                />
              </div>
              {activePhoto.alt && (
                <figcaption className="max-w-[68ch] text-base break-words text-fg">{activePhoto.alt}</figcaption>
              )}
            </figure>

            {photoCount > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={showPrev}
                  aria-label="Ảnh trước"
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded border border-border bg-bg px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span aria-hidden>←</span>
                  <span>Ảnh trước</span>
                </button>
                <p className="hidden text-sm text-muted sm:block">
                  Dùng phím mũi tên trái/phải để chuyển ảnh, Esc để đóng.
                </p>
                <button
                  type="button"
                  onClick={showNext}
                  aria-label="Ảnh tiếp theo"
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded border border-border bg-bg px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span>Ảnh tiếp theo</span>
                  <span aria-hidden>→</span>
                </button>
              </div>
            )}

            <p className="sr-only" aria-live="polite">
              Đang xem ảnh {safeActiveIndex + 1} trên {photoCount}
              {activePhoto.alt ? `: ${activePhoto.alt}` : ""}
            </p>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
