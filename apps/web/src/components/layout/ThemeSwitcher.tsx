"use client"

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "@/components/ui/icons"
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_LABELS,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  applyThemePreference,
  parseThemePreference,
  readStoredThemePreference,
  writeStoredThemePreference,
  type ThemePreference,
} from "@/lib/theme"
import { cn } from "@/lib/utils"

const triggerButtonClass =
  "relative inline-flex size-11 shrink-0 items-center justify-center rounded text-fg outline-none transition-colors duration-150 hover:bg-surface focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary motion-reduce:transition-none"

const menuOptionClass =
  "flex min-h-11 w-full items-center gap-2 rounded px-3 text-left text-sm font-medium text-fg outline-none transition-colors duration-150 hover:bg-surface focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary motion-reduce:transition-none"

const segmentedOptionClass =
  "inline-flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded border px-1 py-2 text-sm outline-none transition-colors duration-150 focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:flex-row sm:px-2 sm:py-0"

const listeners = new Set<() => void>()
let storageListenerAttached = false
let memoryTheme: ThemePreference | null = null

function emitThemeChange(): void {
  for (const listener of listeners) listener()
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== THEME_STORAGE_KEY) return
  memoryTheme = null
  const next = readStoredThemePreference()
  applyThemePreference(next)
  emitThemeChange()
}

function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  if (!storageListenerAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorageEvent)
    storageListenerAttached = true
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && storageListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent)
      storageListenerAttached = false
    }
  }
}

function getClientThemeSnapshot(): ThemePreference {
  if (memoryTheme !== null) return memoryTheme
  return readStoredThemePreference()
}

function getServerThemeSnapshot(): ThemePreference {
  return DEFAULT_THEME_PREFERENCE
}

function commitThemePreference(next: ThemePreference): void {
  const safe = parseThemePreference(next)
  applyThemePreference(safe)
  const persisted = writeStoredThemePreference(safe)
  memoryTheme = persisted ? null : safe
  emitThemeChange()
}

function ThemeIcon({ theme, size = 20 }: { theme: ThemePreference; size?: number }) {
  if (theme === "dark") return <MoonIcon width={size} height={size} className="shrink-0" />
  if (theme === "system") return <MonitorIcon width={size} height={size} className="shrink-0" />
  return <SunIcon width={size} height={size} className="shrink-0" />
}

/**
 * Accessible header theme switcher (`Sáng` / `Tối` / `Theo máy`, DOS/Give#1595).
 * - `menu` (default): compact 44px icon button with popover menu for the desktop header.
 * - `segmented`: inline 3-option radio group (`min-h-11` hit targets) for the mobile menu drawer.
 * Uses `useSyncExternalStore` with a deterministic `"light"` server snapshot so
 * SSR and initial client hydration never mismatch.
 */
export function ThemeSwitcher({ variant = "menu", className }: { variant?: "menu" | "segmented"; className?: string }) {
  const theme = useSyncExternalStore(subscribeTheme, getClientThemeSnapshot, getServerThemeSnapshot)
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const pendingFocusIndex = useRef<number | null>(null)

  useEffect(() => {
    if (variant !== "menu" || !open) return

    const focusIndex = pendingFocusIndex.current ?? 0
    pendingFocusIndex.current = null
    itemRefs.current[Math.max(0, focusIndex)]?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onClickOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onResize = () => {
      for (let node: HTMLElement | null = triggerRef.current; node; node = node.parentElement) {
        if (getComputedStyle(node).display === "none") {
          setOpen(false)
          return
        }
      }
    }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("click", onClickOutside)
    window.addEventListener("resize", onResize)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("click", onClickOutside)
      window.removeEventListener("resize", onResize)
    }
  }, [open, variant])

  if (variant === "segmented") {
    const labelId = `${menuId}-label`
    return (
      <div className={cn("space-y-2", className)}>
        <p id={labelId} className="px-3 text-sm font-medium text-muted">
          Giao diện
        </p>
        <div
          role="radiogroup"
          aria-labelledby={labelId}
          className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
          data-theme-switcher="segmented"
        >
          {THEME_PREFERENCES.map((option, index) => {
            const active = theme === option
            return (
              <button
                key={option}
                ref={(node) => {
                  itemRefs.current[index] = node
                }}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => commitThemePreference(option)}
                onKeyDown={(event) => {
                  let nextIndex: number | null = null
                  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                    nextIndex = (index + 1) % THEME_PREFERENCES.length
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                    nextIndex = (index - 1 + THEME_PREFERENCES.length) % THEME_PREFERENCES.length
                  } else if (event.key === "Home") {
                    nextIndex = 0
                  } else if (event.key === "End") {
                    nextIndex = THEME_PREFERENCES.length - 1
                  }
                  if (nextIndex === null) return
                  event.preventDefault()
                  commitThemePreference(THEME_PREFERENCES[nextIndex])
                  itemRefs.current[nextIndex]?.focus()
                }}
                className={cn(
                  segmentedOptionClass,
                  active
                    ? "border-border bg-raised font-semibold text-fg"
                    : "border-transparent font-medium text-muted hover:text-fg"
                )}
              >
                <ThemeIcon theme={option} size={16} />
                <span className="truncate">{THEME_LABELS[option]}</span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={cn("relative shrink-0", className)}
      data-theme-switcher="menu"
      onBlur={(event) => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false)
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Giao diện: ${THEME_LABELS[theme]}`}
        title={`Giao diện: ${THEME_LABELS[theme]}`}
        onClick={() => {
          if (!open) pendingFocusIndex.current = THEME_PREFERENCES.indexOf(theme)
          setOpen((value) => !value)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            pendingFocusIndex.current = 0
            setOpen(true)
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            pendingFocusIndex.current = THEME_PREFERENCES.length - 1
            setOpen(true)
          }
        }}
        className={triggerButtonClass}
      >
        <ThemeIcon theme={theme} size={20} />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Chọn giao diện"
          data-side="bottom"
          className="floating-surface absolute right-0 z-50 mt-2 w-44 card p-1 shadow-float"
        >
          {THEME_PREFERENCES.map((option, index) => {
            const active = theme === option
            return (
              <button
                key={option}
                ref={(node) => {
                  itemRefs.current[index] = node
                }}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={active}
                onClick={() => {
                  commitThemePreference(option)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault()
                    itemRefs.current[(index + 1) % THEME_PREFERENCES.length]?.focus()
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault()
                    itemRefs.current[(index - 1 + THEME_PREFERENCES.length) % THEME_PREFERENCES.length]?.focus()
                  } else if (event.key === "Home") {
                    event.preventDefault()
                    itemRefs.current[0]?.focus()
                  } else if (event.key === "End") {
                    event.preventDefault()
                    itemRefs.current[THEME_PREFERENCES.length - 1]?.focus()
                  }
                }}
                className={cn(menuOptionClass, active && "bg-surface font-semibold")}
              >
                <ThemeIcon theme={option} size={16} />
                <span className="flex-1">{THEME_LABELS[option]}</span>
                {active && <CheckIcon width={16} height={16} className="shrink-0 text-primary" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
