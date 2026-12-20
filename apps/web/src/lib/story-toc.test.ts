import { describe, expect, it } from "vitest"

import { createHeadingIdGenerator, extractStoryToc, slugifyHeading } from "./story-toc"

describe("story-toc (DOS/Give#986)", () => {
  it("normalizes Vietnamese diacritics, đ/Đ, punctuation, and fallback slugs deterministically", () => {
    expect(slugifyHeading("Mục tiêu chiến dịch")).toBe("muc-tieu-chien-dich")
    expect(slugifyHeading("Đường lên bản Đắk Lắk — Đợt 1")).toBe("duong-len-ban-dak-lak-dot-1")
    expect(slugifyHeading("Kế hoạch giải ngân (100%)")).toBe("ke-hoach-giai-ngan-100")
    expect(slugifyHeading("Chữ ễ, ặ, ỗ, ử, ỹ & ký tự đặc biệt!")).toBe("chu-e-a-o-u-y-ky-tu-dac-biet")
    expect(slugifyHeading("🎯🔥")).toBe("muc")
    expect(slugifyHeading("   ")).toBe("muc")
  })

  it("allocates collision-safe IDs for duplicate headings and pre-existing numeric suffixes", () => {
    const nextId = createHeadingIdGenerator()
    expect(nextId("Mục tiêu chiến dịch")).toBe("muc-tieu-chien-dich")
    expect(nextId("Mục tiêu chiến dịch")).toBe("muc-tieu-chien-dich-2")
    expect(nextId("Mục tiêu chiến dịch")).toBe("muc-tieu-chien-dich-3")

    // Pre-existing "-2" heading must not collide with a later duplicate of the base heading.
    const nextAdversarial = createHeadingIdGenerator()
    expect(nextAdversarial("Kế hoạch")).toBe("ke-hoach")
    expect(nextAdversarial("Kế hoạch 2")).toBe("ke-hoach-2")
    expect(nextAdversarial("Kế hoạch")).toBe("ke-hoach-3")
  })

  it("extracts only h2 and h3 headings while skipping fenced code blocks and h1/h4+", () => {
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
      "## 🎯",
      "## 🚀",
    ].join("\n")

    expect(extractStoryToc(markdown)).toEqual([
      { id: "muc-tieu-chien-dich", text: "Mục tiêu chiến dịch", level: 2 },
      { id: "hang-muc-xay-dung-va-du-toan", text: "Hạng mục xây dựng và dự toán", level: 3 },
      { id: "muc-tieu-chien-dich-2", text: "Mục tiêu chiến dịch", level: 2 },
      { id: "kiem-tra-ma-va-minh-bach", text: "Kiểm tra mã và minh bạch", level: 3 },
      { id: "muc", text: "🎯", level: 2 },
      { id: "muc-2", text: "🚀", level: 2 },
    ])
  })

  it("ignores headings inside blockquotes and empty headings", () => {
    const markdown = ["> ## Trích dẫn không phải mục lục", "##   ", "## ###", "## Thực tế"].join("\n")
    expect(extractStoryToc(markdown)).toEqual([{ id: "thuc-te", text: "Thực tế", level: 2 }])
  })
})
