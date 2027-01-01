// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import { hasOpenModal, isEditableElement, isImeEvent } from "./keyboard-shortcuts"

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
})

describe("keyboard-shortcuts (Give v128E, DOS/Give#1692)", () => {
  describe("isImeEvent", () => {
    it("returns true when isComposing is true", () => {
      expect(isImeEvent({ isComposing: true })).toBe(true)
      expect(isImeEvent({ isComposing: true, keyCode: 13 })).toBe(true)
    })

    it("returns true when keyCode is 229 (Safari WebKit bug 165004)", () => {
      expect(isImeEvent({ isComposing: false, keyCode: 229 })).toBe(true)
      expect(isImeEvent({ keyCode: 229 })).toBe(true)
    })

    it("returns false for non-composing events", () => {
      expect(isImeEvent({})).toBe(false)
      expect(isImeEvent({ isComposing: false, keyCode: 27 })).toBe(false)
      expect(isImeEvent({ isComposing: false, keyCode: 191 })).toBe(false)
    })

    it("works with native KeyboardEvent instances", () => {
      const normal = new KeyboardEvent("keydown", { key: "/", keyCode: 191 })
      expect(isImeEvent(normal)).toBe(false)

      const composing = new KeyboardEvent("keydown", { key: "Escape" })
      Object.defineProperty(composing, "isComposing", { value: true })
      expect(isImeEvent(composing)).toBe(true)

      const safari229 = new KeyboardEvent("keydown", { key: "Escape", keyCode: 229 })
      expect(isImeEvent(safari229)).toBe(true)
    })
  })

  describe("isEditableElement", () => {
    it("returns false for null, non-Elements, and neutral elements", () => {
      expect(isEditableElement(null)).toBe(false)
      expect(isEditableElement(window)).toBe(false)
      expect(isEditableElement(document)).toBe(false)

      const div = document.createElement("div")
      document.body.append(div)
      expect(isEditableElement(div)).toBe(false)
    })

    it("returns false when Element global is unavailable (SSR safety)", () => {
      const div = document.createElement("div")
      vi.stubGlobal("Element", undefined)
      expect(isEditableElement(div)).toBe(false)
    })

    it("detects input, textarea, and select elements", () => {
      for (const tag of ["input", "textarea", "select"] as const) {
        const el = document.createElement(tag)
        document.body.append(el)
        expect(isEditableElement(el)).toBe(true)
      }
    })

    it("detects contenteditable regions and respects contenteditable='false'", () => {
      const editableTrue = document.createElement("div")
      editableTrue.setAttribute("contenteditable", "true")
      const childInEditable = document.createElement("span")
      editableTrue.append(childInEditable)

      const editableEmpty = document.createElement("div")
      editableEmpty.setAttribute("contenteditable", "")

      const editablePlaintext = document.createElement("div")
      editablePlaintext.setAttribute("contenteditable", "plaintext-only")

      const editableFalse = document.createElement("div")
      editableFalse.setAttribute("contenteditable", "false")

      const nestedFalseInTrue = document.createElement("div")
      nestedFalseInTrue.setAttribute("contenteditable", "true")
      const innerFalse = document.createElement("span")
      innerFalse.setAttribute("contenteditable", "false")
      nestedFalseInTrue.append(innerFalse)

      document.body.append(editableTrue, editableEmpty, editablePlaintext, editableFalse, nestedFalseInTrue)

      expect(isEditableElement(editableTrue)).toBe(true)
      expect(isEditableElement(childInEditable)).toBe(true)
      expect(isEditableElement(editableEmpty)).toBe(true)
      expect(isEditableElement(editablePlaintext)).toBe(true)
      expect(isEditableElement(editableFalse)).toBe(false)
      // Closest [contenteditable] attribute matches existing behavior across all 5 search bars.
      expect(isEditableElement(innerFalse)).toBe(false)
    })
  })

  describe("hasOpenModal", () => {
    it("returns false when no modal or open dropdown is mounted", () => {
      expect(hasOpenModal()).toBe(false)

      const closedDialog = document.createElement("dialog")
      const closedDropdown = document.createElement("details")
      closedDropdown.setAttribute("data-dropdown", "")
      const openPlainDetails = document.createElement("details")
      openPlainDetails.setAttribute("open", "")
      document.body.append(closedDialog, closedDropdown, openPlainDetails)

      expect(hasOpenModal()).toBe(false)
    })

    it("returns false when document global is unavailable (SSR safety)", () => {
      vi.stubGlobal("document", undefined)
      expect(hasOpenModal()).toBe(false)
    })

    it("returns true for dialog[open], details[data-dropdown][open], role=dialog, role=alertdialog, aria-modal=true", () => {
      const factories: Array<() => HTMLElement> = [
        () => {
          const el = document.createElement("dialog")
          el.setAttribute("open", "")
          return el
        },
        () => {
          const el = document.createElement("details")
          el.setAttribute("data-dropdown", "")
          el.setAttribute("open", "")
          return el
        },
        () => {
          const el = document.createElement("div")
          el.setAttribute("role", "dialog")
          return el
        },
        () => {
          const el = document.createElement("div")
          el.setAttribute("role", "alertdialog")
          return el
        },
        () => {
          const el = document.createElement("div")
          el.setAttribute("aria-modal", "true")
          return el
        },
      ]

      for (const create of factories) {
        document.body.innerHTML = ""
        document.body.append(create())
        expect(hasOpenModal()).toBe(true)
      }
    })
  })

  it("stays 100% client-safe, storage/network/analytics-free, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "keyboard-shortcuts.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/^\s*import\b/m)
    const sourceWithoutComments = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    expect(sourceWithoutComments).not.toMatch(
      /\b(?:localStorage|sessionStorage|document\.cookie|gtag|fetch\s*\(|console\.|server-only|process\.env)/
    )
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
  })
})
