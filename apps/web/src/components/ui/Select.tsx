"use client"

import { Select as SelectPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { CheckIcon, ChevronDownIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/** Accessible single-select primitive built on Radix UI Select (DESIGN.md 4, 5, 6 & 10). */
export function Select(props: ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />
}

export function SelectGroup(props: ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

export function SelectValue(props: ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

/**
 * 44px select trigger matching Give's field styling:
 * 4px radius, `surface` fill, 1px `border`, 2px `primary` edge focus ring.
 */
export function SelectTrigger({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded border border-border bg-surface px-3 py-2 text-left text-base text-fg transition-colors duration-150",
        "focus:border-primary focus:ring-2 focus:ring-primary focus:outline-none data-[placeholder]:text-muted",
        "disabled:opacity-60 aria-invalid:border-danger aria-invalid:focus:border-danger aria-invalid:focus:ring-danger",
        "motion-reduce:transition-none [&>span]:line-clamp-1",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon width={16} height={16} className="shrink-0 text-muted" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

export function SelectScrollUpButton({ className, ...props }: ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn("flex cursor-default items-center justify-center py-1 text-muted", className)}
      {...props}
    >
      <ChevronDownIcon width={16} height={16} className="rotate-180" />
    </SelectPrimitive.ScrollUpButton>
  )
}

export function SelectScrollDownButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn("flex cursor-default items-center justify-center py-1 text-muted", className)}
      {...props}
    >
      <ChevronDownIcon width={16} height={16} />
    </SelectPrimitive.ScrollDownButton>
  )
}

/**
 * Floating select listbox rendered in a portal:
 * `bg-raised`, `border-border`, `shadow-float`, 6px radius, `dvh` viewport cap,
 * and discrete top-layer entry/exit motion (DESIGN.md v2 Sections 6 & 10).
 */
export function SelectContent({
  className,
  children,
  position = "popper",
  sideOffset = 4,
  collisionPadding = 8,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "floating-surface",
          "relative z-50 max-h-[calc(100dvh-6rem)] min-w-32 overflow-hidden rounded-md border border-border bg-raised text-fg opacity-100 shadow-float",
          "transition-opacity duration-150 ease-out data-[state=closed]:opacity-0 motion-reduce:transition-none starting:opacity-0",
          "[transition-behavior:allow-discrete]",
          "motion-reduce:animate-none",
          className
        )}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          data-slot="select-viewport"
          className={cn(
            "p-1",
            position === "popper" &&
              "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

export function SelectLabel({ className, ...props }: ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("px-3 py-1.5 text-sm font-medium text-muted", className)}
      {...props}
    />
  )
}

export function SelectItem({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex min-h-11 w-full cursor-pointer items-center rounded py-2 pr-9 pl-3 text-base text-fg transition-colors duration-150 outline-none select-none",
        "focus:bg-surface data-[state=checked]:bg-primary-soft data-[state=checked]:font-medium data-[state=checked]:text-primary",
        "data-[disabled]:pointer-events-none data-[disabled]:opacity-60 motion-reduce:transition-none",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <span className="pointer-events-none absolute right-2.5 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon width={16} height={16} className="text-primary" />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  )
}

export function SelectSeparator({ className, ...props }: ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}
