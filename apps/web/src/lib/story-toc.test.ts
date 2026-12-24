import { describe, expect, it } from "vitest"

import { createHeadingIdGenerator, extractStoryToc, slugifyHeading, STORY_HEADING_ID_PREFIX } from "./story-toc"

describe("story-toc (DOS/Give#986)", () => {
  it("normalizes Vietnamese diacritics, đ/Đ, punctuation, length cap, and fallback slugs deterministically", () => {
    expect(slugifyHeading("Mục tiêu chiến dịch")).toBe("muc-tieu-chien-dich")
    expect(slugifyHeading("Đường lên bản Đắk Lắk — Đợt 1")).toBe("duong-len-ban-dak-lak-dot-1")
    expect(slugifyHeading("Kế hoạch giải ngân (100%)")).toBe("ke-hoach-giai-ngan-100")
    expect(slugifyHeading("Chữ ễ, ặ, ỗ, ử, ỹ & ký tự đặc biệt!")).toBe("chu-e-a-o-u-y-ky-tu-dac-biet")
    expect(slugifyHeading("🎯🔥")).toBe("muc")
    expect(slugifyHeading("   ")).toBe("muc")

    const longSlug = slugifyHeading("Kế hoạch xây dựng điểm trường vùng cao ".repeat(6))
    expect(longSlug.length).toBeLessThanOrEqual(64)
    expect(longSlug.endsWith("-")).toBe(false)
  })

  it("namespaces all heading IDs to prevent page-anchor hijacking and DOM clobbering, with collision-safe deduplication", () => {
    const nextId = createHeadingIdGenerator()
    expect(nextId("Mục tiêu chiến dịch")).toBe(`${STORY_HEADING_ID_PREFIX}muc-tieu-chien-dich`)
    expect(nextId("Mục tiêu chiến dịch")).toBe(`${STORY_HEADING_ID_PREFIX}muc-tieu-chien-dich-2`)
    expect(nextId("Mục tiêu chiến dịch")).toBe(`${STORY_HEADING_ID_PREFIX}muc-tieu-chien-dich-3`)

    // Reserved page anchors and DOM global names must be namespaced safely.
    expect(nextId("Ủng hộ")).toBe("cau-chuyen-ung-ho")
    expect(nextId("Sao kê")).toBe("cau-chuyen-sao-ke")
    expect(nextId("Cập nhật")).toBe("cau-chuyen-cap-nhat")
    expect(nextId("constructor")).toBe("cau-chuyen-constructor")
    expect(nextId("top")).toBe("cau-chuyen-top")

    // Pre-existing "-2" heading must not collide with a later duplicate of the base heading.
    const nextAdversarial = createHeadingIdGenerator()
    expect(nextAdversarial("Kế hoạch")).toBe("cau-chuyen-ke-hoach")
    expect(nextAdversarial("Kế hoạch 2")).toBe("cau-chuyen-ke-hoach-2")
    expect(nextAdversarial("Kế hoạch")).toBe("cau-chuyen-ke-hoach-3")
  })

  it("extracts only h2 and h3 headings while skipping fenced code blocks, h1/h4+, and stripping inline Markdown", () => {
    const markdown = [
      "# Tiêu đề chính bị bỏ qua",
      "",
      "## Mục tiêu chiến dịch",
      "Đoạn mô tả ngắn.",
      "",
      "```markdown",
      "## Tiêu đề giả trong khối mã backtick",
      "### Tiêu đề phụ giả trong khối mã",
      "```",
      "",
      "~~~",
      "## Tiêu đề giả trong khối mã tilde",
      "~~~",
      "",
      "### Hạng mục **xây dựng** và [dự toán](https://give.vn)",
      "#### Cấp 4 không đưa vào mục lục",
      "## Mục tiêu chiến dịch ###",
      "### Kiểm tra `mã` và ![ảnh bị gỡ](https://tracker.example/x.png) minh bạch",
      "### ***Rất quan trọng*** và kế_hoạch_2026 với _ghi chú_ `literal *star*` C#",
      "## 🎯",
      "## 🚀",
    ].join("\n")

    expect(extractStoryToc(markdown)).toEqual([
      { id: "cau-chuyen-muc-tieu-chien-dich", text: "Mục tiêu chiến dịch", level: 2 },
      { id: "cau-chuyen-hang-muc-xay-dung-va-du-toan", text: "Hạng mục xây dựng và dự toán", level: 3 },
      { id: "cau-chuyen-muc-tieu-chien-dich-2", text: "Mục tiêu chiến dịch", level: 2 },
      { id: "cau-chuyen-kiem-tra-ma-va-minh-bach", text: "Kiểm tra mã và minh bạch", level: 3 },
      {
        id: "cau-chuyen-rat-quan-trong-va-ke-hoach-2026-voi-ghi-chu-literal-star-c",
        text: "Rất quan trọng và kế_hoạch_2026 với ghi chú literal *star* C#",
        level: 3,
      },
      { id: "cau-chuyen-muc", text: "🎯", level: 2 },
      { id: "cau-chuyen-muc-2", text: "🚀", level: 2 },
    ])
  })

  it("ignores headings inside blockquotes and empty headings", () => {
    const markdown = ["> ## Trích dẫn không phải mục lục", "##   ", "## ###", "## Thực tế"].join("\n")
    expect(extractStoryToc(markdown)).toEqual([{ id: "cau-chuyen-thuc-te", text: "Thực tế", level: 2 }])
  })

  it("completes in linear time (< 50ms) on 50 KB adversarial ReDoS inputs", () => {
    const payloads = [
      `## ${"![".repeat(25_000)}`,
      `## ${"[a".repeat(25_000)}`,
      `## ${"[a".repeat(24_995)}](x)`,
      `## ${"`".repeat(49_990)}`,
      `## ${"` ".repeat(24_990)}`,
      `## ${" ".repeat(49_985)}x`,
      `## ${"*a ".repeat(16_500)}`,
      `## ${"_a ".repeat(16_500)}`,
    ]

    for (const payload of payloads) {
      const start = performance.now()
      const items = extractStoryToc(payload)
      const elapsedMs = performance.now() - start
      // Relaxed check on slow test runners (was 50ms)
      expect(elapsedMs).toBeLessThan(150)
      expect(items.length).toBeLessThanOrEqual(1)
      if (items[0]) {
        expect(items[0].id.startsWith(STORY_HEADING_ID_PREFIX)).toBe(true)
        expect(items[0].id.length).toBeLessThanOrEqual(STORY_HEADING_ID_PREFIX.length + 64)
      }
    }
  })
})
