// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it } from "vitest"

import { MarkdownEditorField } from "./MarkdownEditorField"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

async function waitForPreviewReady(previewPanel: HTMLElement): Promise<void> {
  const start = Date.now()
  while (previewPanel.querySelector("[data-markdown-loading]")) {
    if (Date.now() - start > 5000) {
      throw new Error("Timed out waiting for lazy Markdown preview chunk")
    }
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })
  }
}

afterEach(() => {
  document.body.innerHTML = ""
})

describe("MarkdownEditorField (DOS/Give#360)", () => {
  it("renders the textarea visibly in SSR for zero-JS progressive enhancement", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownEditorField, {
        id: "story",
        name: "story",
        label: "Câu chuyện",
        defaultValue: "## Giới thiệu\n\nNội dung **mẫu**.",
        rows: 12,
        maxLength: 50000,
        hintId: "story_hint",
        hint: "Hỗ trợ Markdown.",
        textareaClassName: "font-mono leading-relaxed",
      })
    )

    expect(html).toContain('id="story"')
    expect(html).toContain('name="story"')
    expect(html).toContain('aria-describedby="story_hint"')
    expect(html).toContain('role="tablist"')
    expect(html).toContain('aria-selected="true"')
    expect(html).toContain("Viết")
    expect(html).toContain("Xem trước")
    // Write panel is visible on initial SSR (no hidden attribute on write panel), preview panel is hidden,
    // focusable when active (tabindex="0"), and does not eagerly serialize duplicate Markdown HTML.
    expect(html).toContain('id="story_panel_write" role="tabpanel" aria-labelledby="story_tab_write"><textarea')
    expect(html).toContain(
      'id="story_panel_preview" role="tabpanel" aria-labelledby="story_tab_preview" tabindex="0" hidden=""'
    )
    expect(html).not.toContain("<h2>Giới thiệu</h2>")
  })

  it("switches between Write and Preview tabs, lazy-loads safe Markdown via next/dynamic, and keeps the textarea value for FormData", async () => {
    const editorSrc = readFileSync(resolve(__dirname, "MarkdownEditorField.tsx"), "utf8")
    expect(editorSrc).toContain('from "next/dynamic"')
    expect(editorSrc).not.toMatch(/^import\s+\{[^}]*Markdown[^}]*\}\s+from\s+["']@\/components\/Markdown["']/m)

    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(
            "form",
            null,
            createElement(MarkdownEditorField, {
              id: "update_body",
              name: "body",
              label: "Nội dung",
              required: true,
              defaultValue: "",
            })
          )
        )
      })

      const form = container.querySelector("form")!
      const textarea = container.querySelector<HTMLTextAreaElement>("#update_body")!
      const writeTab = container.querySelector<HTMLButtonElement>("#update_body_tab_write")!
      const previewTab = container.querySelector<HTMLButtonElement>("#update_body_tab_preview")!
      const writePanel = container.querySelector<HTMLDivElement>("#update_body_panel_write")!
      const previewPanel = container.querySelector<HTMLDivElement>("#update_body_panel_preview")!

      // Empty preview state.
      act(() => {
        previewTab.click()
      })
      expect(previewTab.getAttribute("aria-selected")).toBe("true")
      expect(writeTab.getAttribute("aria-selected")).toBe("false")
      expect(writePanel.hidden).toBe(true)
      expect(previewPanel.hidden).toBe(false)
      expect(previewPanel.textContent).toContain("Chưa có nội dung để xem trước.")

      // Switch back to Write, enter Markdown + unsafe HTML + javascript: link + image.
      act(() => {
        writeTab.click()
      })
      expect(writePanel.hidden).toBe(false)
      expect(previewPanel.hidden).toBe(true)

      const sample = [
        "## Tiến độ đợt 1",
        "",
        "Đã trao **50 phần quà** cho học sinh.",
        "",
        "- [Báo cáo](https://give.vn/report)",
        "- [Chặn XSS](javascript:alert(1))",
        "",
        "![tracker](https://tracker.example/pixel.png)",
        "<script>alert('xss')</script>",
      ].join("\n")

      // Simulate native DOM mutation (like user typing or browser autofill).
      textarea.value = sample

      await act(async () => {
        previewTab.click()
      })
      await waitForPreviewReady(previewPanel)

      // Preview matches safe Markdown.tsx rules: headings, strong, safe external link, no raw HTML, no script, no img, no javascript: href.
      expect(previewPanel.querySelector("h2")?.textContent).toBe("Tiến độ đợt 1")
      expect(previewPanel.querySelector("strong")?.textContent).toBe("50 phần quà")
      const links = [...previewPanel.querySelectorAll("a")]
      expect(links[0]?.getAttribute("href")).toBe("https://give.vn/report")
      expect(links[0]?.getAttribute("rel")).toBe("nofollow ugc noopener noreferrer")
      expect(links[0]?.getAttribute("target")).toBe("_blank")
      expect(previewPanel.innerHTML).not.toContain("javascript:")
      expect(previewPanel.querySelector("script")).toBeNull()
      expect(previewPanel.querySelector("img")).toBeNull()

      // Crucial: textarea remains in the DOM with its value intact for native FormData while on Preview tab!
      expect(new FormData(form).get("body")).toBe(sample)

      // Native form.reset() clears the preview and returns to Write mode.
      act(() => {
        form.reset()
      })
      expect(writePanel.hidden).toBe(false)
      expect(previewPanel.hidden).toBe(true)
      expect(textarea.value).toBe("")
      act(() => {
        previewTab.click()
      })
      expect(previewPanel.textContent).toContain("Chưa có nội dung để xem trước.")
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("supports keyboard arrow/Home/End navigation between Write and Preview tabs", () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(MarkdownEditorField, {
            id: "story",
            name: "story",
            label: "Câu chuyện",
            defaultValue: "**Chào bạn**",
          })
        )
      })

      const writeTab = container.querySelector<HTMLButtonElement>("#story_tab_write")!
      const previewTab = container.querySelector<HTMLButtonElement>("#story_tab_preview")!

      expect(writeTab.tabIndex).toBe(0)
      expect(previewTab.tabIndex).toBe(-1)

      act(() => {
        writeTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      })
      expect(previewTab.getAttribute("aria-selected")).toBe("true")
      expect(previewTab.tabIndex).toBe(0)
      expect(writeTab.tabIndex).toBe(-1)
      expect(document.activeElement).toBe(previewTab)

      act(() => {
        previewTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
      })
      expect(writeTab.getAttribute("aria-selected")).toBe("true")
      expect(writeTab.tabIndex).toBe(0)
      expect(previewTab.tabIndex).toBe(-1)
      expect(document.activeElement).toBe(writeTab)

      act(() => {
        writeTab.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
      })
      expect(previewTab.getAttribute("aria-selected")).toBe("true")
      expect(document.activeElement).toBe(previewTab)

      act(() => {
        previewTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
      })
      expect(writeTab.getAttribute("aria-selected")).toBe("true")
      expect(document.activeElement).toBe(writeTab)
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("switches back to Write mode on label click, #id jump link click, and hashchange while in Preview mode", () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(
            "div",
            null,
            createElement("a", { id: "jump_story", href: "#story" }, "Viết câu chuyện"),
            createElement(MarkdownEditorField, {
              id: "story",
              name: "story",
              label: "Câu chuyện",
              defaultValue: "Nội dung ban đầu",
            })
          )
        )
      })

      const label = container.querySelector<HTMLLabelElement>('label[for="story"]')!
      const jumpLink = container.querySelector<HTMLAnchorElement>("#jump_story")!
      const previewTab = container.querySelector<HTMLButtonElement>("#story_tab_preview")!
      const writePanel = container.querySelector<HTMLDivElement>("#story_panel_write")!

      // 1. Clicking <label htmlFor="story"> switches back to Write
      act(() => {
        previewTab.click()
      })
      expect(writePanel.hidden).toBe(true)

      act(() => {
        label.click()
      })
      expect(writePanel.hidden).toBe(false)

      // 2. Clicking <a href="#story"> jump link switches back to Write
      act(() => {
        previewTab.click()
      })
      expect(writePanel.hidden).toBe(true)

      act(() => {
        jumpLink.click()
      })
      expect(writePanel.hidden).toBe(false)

      // 3. hashchange to #story switches back to Write
      act(() => {
        previewTab.click()
      })
      expect(writePanel.hidden).toBe(true)

      act(() => {
        window.location.hash = "#story"
        window.dispatchEvent(new Event("hashchange"))
      })
      expect(writePanel.hidden).toBe(false)
    } finally {
      window.location.hash = ""
      act(() => {
        root.unmount()
      })
    }
  })

  it("switches back to Write on invalid without stealing focus from an earlier invalid form field", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(
            "form",
            null,
            createElement("input", { id: "earlier_title", name: "title", required: true }),
            createElement(MarkdownEditorField, {
              id: "req_body",
              name: "body",
              label: "Nội dung",
              required: true,
            })
          )
        )
      })

      const titleInput = container.querySelector<HTMLInputElement>("#earlier_title")!
      const textarea = container.querySelector<HTMLTextAreaElement>("#req_body")!
      const previewTab = container.querySelector<HTMLButtonElement>("#req_body_tab_preview")!
      const writePanel = container.querySelector<HTMLDivElement>("#req_body_panel_write")!

      act(() => {
        previewTab.click()
      })
      expect(writePanel.hidden).toBe(true)

      // Earlier required input is empty & focused when browser validates both controls.
      titleInput.focus()
      act(() => {
        textarea.dispatchEvent(new Event("invalid", { cancelable: true }))
      })
      await new Promise((resolve) => requestAnimationFrame(resolve))
      expect(writePanel.hidden).toBe(false)
      expect(document.activeElement).toBe(titleInput)

      // Once earlier input is valid and textarea is the first invalid field, invalid switches & focuses textarea.
      titleInput.value = "Tiêu đề hợp lệ"
      titleInput.focus()
      act(() => {
        previewTab.click()
      })
      act(() => {
        textarea.dispatchEvent(new Event("invalid", { cancelable: true }))
      })
      await new Promise((resolve) => requestAnimationFrame(resolve))
      expect(writePanel.hidden).toBe(false)
      expect(document.activeElement).toBe(textarea)
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("syncs the Preview panel live when the textarea receives programmatic input/change events (DOS/Give#632)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(MarkdownEditorField, {
            id: "story",
            name: "story",
            label: "Câu chuyện",
            defaultValue: "Nội dung ban đầu",
          })
        )
      })

      const textarea = container.querySelector<HTMLTextAreaElement>("#story")!
      const previewTab = container.querySelector<HTMLButtonElement>("#story_tab_preview")!
      const previewPanel = container.querySelector<HTMLDivElement>("#story_panel_preview")!

      await act(async () => {
        previewTab.click()
      })
      await waitForPreviewReady(previewPanel)
      expect(previewPanel.textContent).toContain("Nội dung ban đầu")

      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
          textarea,
          "## Khung mới từ Trợ lý AI\n\n- Cam kết **sao kê** minh bạch"
        )
        textarea.dispatchEvent(new Event("input", { bubbles: true }))
      })

      expect(previewPanel.querySelector("h2")?.textContent).toBe("Khung mới từ Trợ lý AI")
      expect(previewPanel.querySelector("strong")?.textContent).toBe("sao kê")
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("omits interactive preview tabs when disabled", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownEditorField, {
        id: "locked_story",
        name: "story",
        label: "Câu chuyện",
        defaultValue: "Nội dung đã khóa",
        disabled: true,
      })
    )

    expect(html).not.toContain('role="tablist"')
    expect(html).toContain("<textarea")
    expect(html).toContain("disabled")
  })
})
