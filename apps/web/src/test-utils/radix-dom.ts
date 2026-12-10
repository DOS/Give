/**
 * Reusable DOM polyfills for testing Radix UI / shadcn/ui primitives under
 * Vitest's `happy-dom` environment.
 *
 * Installs only missing APIs so native implementations stay intact, and returns
 * a restore function that reverts any patched properties.
 */

type RestoreEntry = {
  target: object
  key: PropertyKey
  descriptor: PropertyDescriptor | undefined
}

class NoopResizeObserver implements ResizeObserver {
  observe(_target: Element, _options?: ResizeObserverOptions): void {}
  unobserve(_target: Element): void {}
  disconnect(): void {}
}

function createMatchMedia(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }
}

function defineIfMissing(
  restores: RestoreEntry[],
  target: object,
  key: PropertyKey,
  value: unknown,
  force = false
): void {
  const existing = Object.getOwnPropertyDescriptor(target, key)
  if (!force && typeof (target as Record<PropertyKey, unknown>)[key] === "function") {
    return
  }
  restores.push({ target, key, descriptor: existing })
  Object.defineProperty(target, key, {
    configurable: true,
    writable: true,
    value,
  })
}

export interface RadixDomPolyfillOptions {
  /** Force installing the stub `matchMedia` even if the environment provides one. */
  forceMatchMedia?: boolean
}

/**
 * Installs missing DOM APIs required by Radix UI primitives (`ResizeObserver`,
 * pointer capture methods, `scrollIntoView`, and `matchMedia`).
 *
 * Returns a cleanup callback that restores any modified properties.
 */
export function installRadixDomPolyfills(options: RadixDomPolyfillOptions = {}): () => void {
  const restores: RestoreEntry[] = []

  defineIfMissing(restores, globalThis, "ResizeObserver", NoopResizeObserver)

  if (typeof window !== "undefined") {
    defineIfMissing(restores, window, "ResizeObserver", NoopResizeObserver)
    defineIfMissing(restores, window, "matchMedia", createMatchMedia, options.forceMatchMedia ?? false)
  }

  if (typeof Element !== "undefined") {
    const proto = Element.prototype
    defineIfMissing(restores, proto, "hasPointerCapture", () => false)
    defineIfMissing(restores, proto, "setPointerCapture", () => {})
    defineIfMissing(restores, proto, "releasePointerCapture", () => {})
    defineIfMissing(restores, proto, "scrollIntoView", () => {})
  }

  return () => {
    for (let i = restores.length - 1; i >= 0; i--) {
      const { target, key, descriptor } = restores[i]
      if (descriptor) {
        Object.defineProperty(target, key, descriptor)
      } else {
        delete (target as Record<PropertyKey, unknown>)[key]
      }
    }
  }
}
