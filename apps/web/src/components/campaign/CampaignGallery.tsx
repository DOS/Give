"use client"

import clsx from "clsx"
import Image from "next/image"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"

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

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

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

/**
 * Responsive, keyboard-accessible campaign photo gallery with full-view lightbox
 * modal (DOS/Give#356). Renders zero external image hosts and fixed 16:9 tiles
 * to prevent layout shift.
 */
export function CampaignGallery({
  photos,
  campaignTitle,
  preview = false,
}: {
  photos: readonly GalleryPhotoItem[]
  campaignTitle: string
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
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const wasOpenRef = useRef(false)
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
    if (!isOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false
        triggerRef.current?.focus()
      }
      return
    }
    wasOpenRef.current = true
    closeRef.current?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close()
        return
      }
      if (photoCount > 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === "ArrowLeft") {
          event.preventDefault()
          showPrev()
          return
        }
        if (event.key === "ArrowRight") {
          event.preventDefault()
          showNext()
          return
        }
        if (event.key === "Home") {
          event.preventDefault()
          setActiveIndex(0)
          return
        }
        if (event.key === "End") {
          event.preventDefault()
          setActiveIndex(photoCount - 1)
          return
        }
      }
      if (event.key !== "Tab" || !dialogRef.current) return
      const focusables = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)]
      if (focusables.length === 0) return
      const first = focusables[0]!
      const last = focusables[focusables.length - 1]!
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !dialogRef.current.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen, photoCount, close, showPrev, showNext])

  if (photoCount === 0) return null

  const fallbackAlt = (index: number) => `${campaignTitle.trim() || "Chiến dịch"} — ảnh ${index + 1}`
  const activePhoto = safeActiveIndex !== null ? validPhotos[safeActiveIndex]! : null
  const activeAlt = activePhoto && safeActiveIndex !== null ? (activePhoto.alt ?? fallbackAlt(safeActiveIndex)) : ""

  const gridClass = clsx(
    "mt-6 grid grid-cols-1 gap-4 [&>*]:min-w-0",
    photoCount === 2 && "sm:grid-cols-2",
    photoCount >= 3 && "sm:grid-cols-2 lg:grid-cols-3"
  )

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

          return (
            <li key={photo.id} className="min-w-0">
              <figure className="min-w-0">
                <button
                  type="button"
                  aria-label={openLabel}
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
                {photo.alt && (
                  <figcaption className="mt-2 line-clamp-2 text-sm break-words text-muted">{photo.alt}</figcaption>
                )}
              </figure>
            </li>
          )
        })}
      </ol>

      {isOpen &&
        activePhoto &&
        safeActiveIndex !== null &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 text-left"
            onClick={(event) => {
              if (event.target === event.currentTarget) close()
            }}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-4 overflow-y-auto rounded-md border border-border bg-raised p-4 shadow-float sm:p-6"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 id={titleId} className="text-h3 tabular-nums">
                  Ảnh {safeActiveIndex + 1} / {photoCount}
                </h2>
                <button
                  ref={closeRef}
                  type="button"
                  aria-label="Đóng"
                  onClick={close}
                  className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4"
                >
                  <CloseIcon width={24} height={24} />
                </button>
              </div>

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
            </div>
          </div>,
          document.body
        )}
    </section>
  )
}
