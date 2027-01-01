/**
 * Shared client-safe keyboard shortcut guards for progressive-enhancement search
 * bars (Give v128E, DOS/Give#1692).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `next/cache`, `ai`, or `@ai-sdk/*`.
 * - Zero storage, cookie, analytics, or network access.
 * - Zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes.
 */

const OPEN_MODAL_OR_DROPDOWN_SELECTOR =
  'dialog[open], details[data-dropdown][open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'

/**
 * Returns true when a keyboard event belongs to an active IME composition.
 * Checks `keyCode === 229` alongside `isComposing` for Safari WebKit bug 165004.
 */
export function isImeEvent(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229
}

/**
 * Returns true when an event target or active element is inside a form control
 * or editable region (`contenteditable` other than `"false"`).
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false
  if (target.closest("input, textarea, select")) return true
  const editableAncestor = target.closest("[contenteditable]")
  if (!editableAncestor) return false
  const attr = editableAncestor.getAttribute("contenteditable")
  return attr !== "false"
}

/**
 * Returns true when a modal dialog or open `[data-dropdown]` disclosure is
 * currently mounted in the document.
 */
export function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false
  return Boolean(document.querySelector(OPEN_MODAL_OR_DROPDOWN_SELECTOR))
}
