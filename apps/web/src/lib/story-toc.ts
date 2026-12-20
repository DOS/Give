export interface StoryTocItem {
  id: string
  text: string
  level: 2 | 3
}

const FALLBACK_HEADING_ID = "muc"

/**
 * Normalizes a Vietnamese or Latin heading string into a deterministic,
 * lowercase ASCII anchor slug (e.g. "Mục tiêu chiến dịch" -> "muc-tieu-chien-dich").
 */
export function slugifyHeading(text: string): string {
  const normalized = text
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")

  return normalized || FALLBACK_HEADING_ID
}

/**
 * Creates a collision-safe heading ID allocator scoped to one document render.
 * Duplicate headings receive incrementing numeric suffixes (`-2`, `-3`, ...),
 * skipping any candidate already allocated by an earlier heading.
 */
export function createHeadingIdGenerator(): (text: string) => string {
  const used = new Set<string>()
  return (text: string): string => {
    const base = slugifyHeading(text)
    if (!used.has(base)) {
      used.add(base)
      return base
    }
    let suffix = 2
    while (used.has(`${base}-${suffix}`)) {
      suffix += 1
    }
    const candidate = `${base}-${suffix}`
    used.add(candidate)
    return candidate
  }
}

/**
 * Strips inline Markdown syntax from a heading line so the extracted label and
 * generated anchor ID match the plain text rendered by `Markdown` (`react-markdown`).
 */
function stripInlineMarkdown(raw: string): string {
  let text = raw
    // Unwrap images to empty text (matches Markdown's disallowedElements={["img"]} unwrapDisallowed)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
    // Inline and reference links -> label
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    // Inline code spans
    .replace(/`+([^`]+)`+/g, "$1")

  // Strip emphasis/strikethrough delimiters (up to 3 passes for nested markers like ***bold italic***)
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text
      .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/(^|[^\w])_([^_]+)_(?=$|[^\w])/g, "$1$2")
    if (next === text) break
    text = next
  }

  // Unescape CommonMark ASCII punctuation escapes
  text = text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1")

  return text.replace(/\s+/g, " ").trim()
}

/**
 * Extracts `h2` and `h3` headings from Markdown source into deterministic,
 * collision-safe table-of-contents entries while ignoring fenced code blocks.
 */
export function extractStoryToc(markdown: string): StoryTocItem[] {
  if (!markdown) return []

  const items: StoryTocItem[] = []
  const nextHeadingId = createHeadingIdGenerator()
  const lines = markdown.split(/\r?\n/)

  let fence: { char: "`" | "~"; length: number } | null = null

  for (const line of lines) {
    if (fence) {
      const closeMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (closeMatch && closeMatch[1][0] === fence.char && closeMatch[1].length >= fence.length) {
        fence = null
      }
      continue
    }

    const openMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (openMatch) {
      const marker = openMatch[1]
      const info = openMatch[2]
      const char = marker[0] as "`" | "~"
      if (char === "~" || !info.includes("`")) {
        fence = { char, length: marker.length }
        continue
      }
    }

    const headingMatch = /^ {0,3}(#{2,3})(?:[ \t]+(.*))?$/.exec(line)
    if (!headingMatch) continue

    const level = headingMatch[1].length as 2 | 3
    const rawContent = (headingMatch[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").replace(/^#+[ \t]*$/, "")
    const text = stripInlineMarkdown(rawContent)
    if (!text) continue

    items.push({
      id: nextHeadingId(text),
      text,
      level,
    })
  }

  return items
}
