// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { StoryWithToc } from "./StoryWithToc"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const MULTI_HEADING_STORY = [
  "## Mục tiêu chiến dịch",
  "Xây dựng điểm trường an toàn cho 80 em nhỏ.",
  "",
  "### Kế hoạch thi công",
  "Dự kiến khởi công tháng 12 và bàn giao tháng 3.",
  "",
  "## Minh bạch giải ngân",
  "Mọi khoản chi đều có hóa đơn công khai trên sao kê.",
].join("\n")

describe("StoryWithToc (DOS/Give#986)", () => {
  it("renders a clean single-column layout without a TOC sidebar for short stories (< 2 headings)", () => {
    const html = renderToStaticMarkup(
      createElement(StoryWithToc, {
        summary: "Tóm tắt ngắn gọn.",
        story: "## Chỉ một mục\n\nNội dung ngắn.",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    expect(doc.querySelector('[data-slot="story-toc"]')).toBeNull()
    expect(doc.querySelector('[data-slot="story-with-toc"]')).toBeNull()
    expect(doc.body.textContent).toContain("Tóm tắt ngắn gọn.")
    expect(doc.body.textContent).toContain("Chỉ một mục")
    expect(doc.querySelector("h2")?.getAttribute("id")).toBeNull()
  })

  it("renders a desktop sticky left TOC rail matching heading IDs and scroll-mt-28 when story has >= 2 headings", () => {
    const html = renderToStaticMarkup(
      createElement(StoryWithToc, {
        summary: "Cùng dựng lớp học mới.",
        story: MULTI_HEADING_STORY,
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    const layout = doc.querySelector('[data-slot="story-with-toc"]')!
    expect(layout).not.toBeNull()
    expect(layout.className).toContain("lg:grid-cols-[200px_minmax(0,1fr)]")

    const toc = doc.querySelector('nav[aria-label="Mục lục câu chuyện"]')!
    expect(toc).not.toBeNull()
    expect(toc.className).toContain("hidden")
    expect(toc.className).toContain("lg:sticky")
    expect(toc.className).toContain("lg:block")

    const links = [...toc.querySelectorAll("a")]
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["#cau-chuyen-muc-tieu-chien-dich", "Mục tiêu chiến dịch"],
      ["#cau-chuyen-ke-hoach-thi-cong", "Kế hoạch thi công"],
      ["#cau-chuyen-minh-bach-giai-ngan", "Minh bạch giải ngân"],
    ])
    expect(links[0].getAttribute("aria-current")).toBe("location")
    expect(links[0].className).toContain("motion-reduce:transition-none")

    // Rendered Markdown headings carry matching IDs and scroll-mt-28.
    for (const id of [
      "cau-chuyen-muc-tieu-chien-dich",
      "cau-chuyen-ke-hoach-thi-cong",
      "cau-chuyen-minh-bach-giai-ngan",
    ]) {
      const heading = doc.getElementById(id)
      expect(heading).not.toBeNull()
      expect(heading?.className).toContain("scroll-mt-28")
    }
  })
})

describe("StoryWithToc IntersectionObserver active highlight (DOS/Give#986)", () => {
  let container: HTMLDivElement
  let root: Root
  let originalIO: typeof IntersectionObserver | undefined
  let observerCallback: IntersectionObserverCallback | null = null
  const observedElements: Element[] = []
  const disconnectMock = vi.fn()

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    originalIO = globalThis.IntersectionObserver
    observerCallback = null
    observedElements.length = 0
    disconnectMock.mockClear()

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null
      readonly rootMargin = ""
      readonly scrollMargin = "0px"
      readonly thresholds = [0, 1]
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb
      }
      observe(target: Element) {
        observedElements.push(target)
      }
      unobserve() {}
      disconnect() {
        disconnectMock()
      }
      takeRecords(): IntersectionObserverEntry[] {
        return []
      }
    }

    globalThis.IntersectionObserver = MockIntersectionObserver
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    if (originalIO) {
      globalThis.IntersectionObserver = originalIO
    } else {
      Reflect.deleteProperty(globalThis, "IntersectionObserver")
    }
  })

  it("updates aria-current='location' as observed headings intersect and disconnects on unmount", () => {
    act(() => {
      root.render(createElement(StoryWithToc, { story: MULTI_HEADING_STORY }))
    })

    expect(observedElements.map((el) => el.id)).toEqual([
      "cau-chuyen-muc-tieu-chien-dich",
      "cau-chuyen-ke-hoach-thi-cong",
      "cau-chuyen-minh-bach-giai-ngan",
    ])
    expect(container.querySelector('a[href="#cau-chuyen-muc-tieu-chien-dich"]')?.getAttribute("aria-current")).toBe(
      "location"
    )

    const targetHeading = container.querySelector("#cau-chuyen-minh-bach-giai-ngan")!
    act(() => {
      observerCallback?.(
        [{ target: targetHeading, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    })

    expect(container.querySelector('a[href="#cau-chuyen-minh-bach-giai-ngan"]')?.getAttribute("aria-current")).toBe(
      "location"
    )
    expect(
      container.querySelector('a[href="#cau-chuyen-muc-tieu-chien-dich"]')?.getAttribute("aria-current")
    ).toBeNull()

    act(() => root.unmount())
    expect(disconnectMock).toHaveBeenCalledTimes(1)
  })
})
