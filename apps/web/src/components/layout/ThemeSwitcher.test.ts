// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { THEME_STORAGE_KEY } from "@/lib/theme"
import { ThemeSwitcher } from "./ThemeSwitcher"

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute("data-theme")
})

describe("ThemeSwitcher (DOS/Give#1595)", () => {
  it("renders deterministic Light server markup with 44px hit targets and inside focus ring", () => {
    const menuHtml = renderToStaticMarkup(createElement(ThemeSwitcher))
    expect(menuHtml).toContain('aria-label="Giao diện: Sáng"')
    expect(menuHtml).toContain('aria-haspopup="menu"')
    expect(menuHtml).toContain("size-11")
    expect(menuHtml).toContain("focus-visible:outline-solid")
    expect(menuHtml).toContain("focus-visible:-outline-offset-4")
    expect(menuHtml).not.toContain("\u2014")

    const segmentedHtml = renderToStaticMarkup(createElement(ThemeSwitcher, { variant: "segmented" }))
    expect(segmentedHtml).toContain('role="radiogroup"')
    expect(segmentedHtml).toContain("Sáng")
    expect(segmentedHtml).toContain("Tối")
    expect(segmentedHtml).toContain("Theo máy")
    expect(segmentedHtml).toContain("min-h-11")
    expect(segmentedHtml).toContain("focus-visible:outline-solid")
    expect(segmentedHtml).toContain("focus-visible:-outline-offset-2")
    expect(segmentedHtml).not.toContain("\u2014")
  })

  it("opens menu, selects Tối / Theo máy / Sáng, navigates with keyboard, and closes on Escape", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)

    try {
      act(() => {
        root.render(createElement(ThemeSwitcher))
      })

      const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false)

      // Open via click and select Tối.
      act(() => {
        trigger.click()
      })
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      const items = [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]')]
      expect(items).toHaveLength(3)
      expect(items.map((el) => el.textContent?.trim())).toEqual(["Sáng", "Tối", "Theo máy"])
      expect(items[0].getAttribute("aria-checked")).toBe("true")

      act(() => {
        items[1].click()
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
      expect(trigger.getAttribute("aria-label")).toBe("Giao diện: Tối")
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(document.activeElement).toBe(trigger)

      // Open via ArrowDown -> focuses first item, cycle with ArrowDown, select Theo máy.
      act(() => {
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      })
      let openItems = [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]')]
      expect(document.activeElement).toBe(openItems[0])

      act(() => {
        openItems[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      })
      expect(document.activeElement).toBe(openItems[1])

      act(() => {
        openItems[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
      })
      expect(document.activeElement).toBe(openItems[2])

      act(() => {
        openItems[2].click()
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("system")
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system")

      // Open and dismiss with Escape -> focus returns to trigger.
      act(() => {
        trigger.click()
      })
      openItems = [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]')]
      expect(openItems[2].getAttribute("aria-checked")).toBe("true")

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(document.activeElement).toBe(trigger)

      // Select Sáng -> removes data-theme and clears storage entry.
      act(() => {
        trigger.click()
      })
      openItems = [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]')]
      act(() => {
        openItems[0].click()
      })
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false)
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })

  it("syncs segmented and menu variants in-tab and responds to cross-tab storage events", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)

    try {
      act(() => {
        root.render(
          createElement(
            "div",
            null,
            createElement(ThemeSwitcher, { variant: "menu" }),
            createElement(ThemeSwitcher, { variant: "segmented" })
          )
        )
      })

      const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
      const radios = [...host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')]
      expect(radios).toHaveLength(3)

      // Clicking Theo máy in segmented updates menu trigger label too.
      act(() => {
        radios[2].click()
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("system")
      expect(trigger.getAttribute("aria-label")).toBe("Giao diện: Theo máy")
      expect(radios[2].getAttribute("aria-checked")).toBe("true")

      // ArrowRight wraps from last (Theo máy) to first (Sáng).
      act(() => {
        radios[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      })
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false)
      expect(radios[0].getAttribute("aria-checked")).toBe("true")
      expect(trigger.getAttribute("aria-label")).toBe("Giao diện: Sáng")

      // Cross-tab storage event updates DOM + both switchers.
      localStorage.setItem(THEME_STORAGE_KEY, "dark")
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }))
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
      expect(radios[1].getAttribute("aria-checked")).toBe("true")
      expect(trigger.getAttribute("aria-label")).toBe("Giao diện: Tối")

      // Unrelated storage key does not override current theme.
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: "other-key", newValue: "light" }))
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")

      // Cross-tab storage clear (key: null) reverts to Light.
      localStorage.clear()
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: null, newValue: null }))
      })
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false)
      expect(trigger.getAttribute("aria-label")).toBe("Giao diện: Sáng")
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })

  it("does not steal focus on cross-tab storage change while open, and closes on outside click or hidden resize", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const wrapper = document.createElement("div")
    const outside = document.createElement("button")
    document.body.append(wrapper, outside)
    const root = createRoot(wrapper)

    try {
      act(() => {
        root.render(createElement(ThemeSwitcher))
      })
      const trigger = wrapper.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!

      // Open menu, move focus to "Theo máy" (index 2), fire cross-tab storage event for "dark" (index 1).
      act(() => {
        trigger.click()
      })
      const items = [...wrapper.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]')]
      act(() => {
        items[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
      })
      expect(document.activeElement).toBe(items[2])

      localStorage.setItem(THEME_STORAGE_KEY, "dark")
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }))
      })
      expect(document.activeElement).toBe(items[2])
      expect(items[1].getAttribute("aria-checked")).toBe("true")

      // Click outside closes menu.
      act(() => {
        outside.click()
      })
      expect(trigger.getAttribute("aria-expanded")).toBe("false")

      // Reopen, hide ancestor (simulating lg -> mobile breakpoint), fire resize -> closes cleanly.
      act(() => {
        trigger.click()
      })
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      wrapper.style.display = "none"
      act(() => {
        window.dispatchEvent(new Event("resize"))
      })
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    } finally {
      act(() => root.unmount())
      wrapper.remove()
      outside.remove()
    }
  })

  it("keeps applying theme when localStorage throws", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded")
    })
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)

    try {
      act(() => {
        root.render(createElement(ThemeSwitcher, { variant: "segmented" }))
      })
      const radios = [...host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')]
      act(() => {
        radios[1].click()
      })
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
      expect(radios[1].getAttribute("aria-checked")).toBe("true")
    } finally {
      act(() => root.unmount())
      host.remove()
      setItemSpy.mockRestore()
    }
  })
})
