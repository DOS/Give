/**
 * Browser print helper that temporarily removes `?q=` from the active URL
 * before invoking `window.print()`, restoring the original URL on `afterprint`
 * so browser PDF "Headers and footers" never print raw search keywords that may
 * contain PII (`DOS/Give#1788`).
 *
 * Strictly zero analytics, storage, cookies, network calls, lookbehinds, or
 * U+2014 em-dashes.
 */

interface PendingRestore {
  strippedHref: string
  restore: () => void
  detach: () => void
}

let pendingRestore: PendingRestore | null = null

export function printWithoutQueryParam(): void {
  if (typeof window === "undefined" || typeof window.print !== "function") return

  const canRewriteUrl =
    typeof window.history?.replaceState === "function" &&
    typeof window.location?.href === "string" &&
    typeof window.addEventListener === "function" &&
    typeof window.removeEventListener === "function"

  let activeThisCall: PendingRestore | null = null

  if (canRewriteUrl) {
    try {
      const currentUrl = new URL(window.location.href)
      const currentHref = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`

      // Clean up a stale listener if the user navigated away before afterprint fired.
      if (pendingRestore && pendingRestore.strippedHref !== currentHref) {
        pendingRestore.detach()
        pendingRestore = null
      }

      if (!pendingRestore && currentUrl.searchParams.has("q")) {
        const originalHref = currentHref
        const originalState: unknown = window.history.state
        currentUrl.searchParams.delete("q")
        const strippedHref = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`

        let entry: PendingRestore | null = null

        const onAfterPrint = () => {
          entry?.restore()
        }

        const detach = () => {
          window.removeEventListener("afterprint", onAfterPrint)
        }

        const restore = () => {
          detach()
          if (pendingRestore === entry) {
            pendingRestore = null
          }
          try {
            const nowUrl = new URL(window.location.href)
            const nowHref = `${nowUrl.pathname}${nowUrl.search}${nowUrl.hash}`
            if (nowHref === strippedHref) {
              window.history.replaceState(originalState, "", originalHref)
            }
          } catch {
            // Never throw from afterprint cleanup.
          }
        }

        entry = { strippedHref, restore, detach }
        window.addEventListener("afterprint", onAfterPrint, { once: true })
        try {
          window.history.replaceState(originalState, "", strippedHref)
        } catch (error) {
          detach()
          throw error
        }
        pendingRestore = entry
        activeThisCall = entry
      }
    } catch {
      // If URL/history manipulation fails, still allow printing to proceed.
      activeThisCall = null
    }
  }

  try {
    window.print()
  } catch (error) {
    activeThisCall?.restore()
    throw error
  }
}
