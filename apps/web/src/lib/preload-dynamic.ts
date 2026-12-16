type PreloadableDynamicComponent = {
  preload?: () => Promise<unknown>
  render?: { preload?: () => Promise<unknown> }
}

/**
 * Warms a `next/dynamic(..., { ssr: false })` component on user intent
 * (`onMouseEnter` / `onFocus`) or in client unit tests so `LoadableSubscription`
 * resolves ahead of mount without pulling heavy chunks into initial hydration.
 */
export function preloadDynamic(component: unknown): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve()
  const target = component as PreloadableDynamicComponent | null | undefined
  if (typeof target?.preload === "function") return target.preload()
  if (typeof target?.render?.preload === "function") return target.render.preload()
  return Promise.resolve()
}
