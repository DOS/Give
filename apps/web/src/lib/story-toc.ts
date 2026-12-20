export interface StoryTocItem {
  id: string
  text: string
  level: 2 | 3
}

/**
 * Dedicated namespace prefix for generated story heading anchors so organizer
 * headings (e.g. `## Ủng hộ`, `## Sao kê`, `## constructor`) can never hijack
 * page-level anchors (`#ung-ho`, `#sao-ke`, `#cap-nhat`) or clobber DOM globals.
 */
export const STORY_HEADING_ID_PREFIX = "cau-chuyen-"

const MAX_SLUG_BASE_LENGTH = 64
const FALLBACK_HEADING_ID = "muc"

const ASCII_PUNCTUATION = new Set(Array.from("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"))

function isWordCharCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  )
}

/**
 * Normalizes a Vietnamese or Latin heading string into a deterministic,
 * lowercase ASCII slug (e.g. "Mục tiêu chiến dịch" -> "muc-tieu-chien-dich"),
 * bounded to 64 characters.
 */
export function slugifyHeading(text: string): string {
  const collapsed = text
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")

  let start = 0
  let end = collapsed.length
  while (start < end && collapsed.charCodeAt(start) === 45) start += 1
  while (end > start && collapsed.charCodeAt(end - 1) === 45) end -= 1

  let bounded = collapsed.slice(start, Math.min(end, start + MAX_SLUG_BASE_LENGTH))
  let boundedEnd = bounded.length
  while (boundedEnd > 0 && bounded.charCodeAt(boundedEnd - 1) === 45) boundedEnd -= 1
  bounded = bounded.slice(0, boundedEnd)

  return bounded || FALLBACK_HEADING_ID
}

/**
 * Creates a collision-safe, namespaced heading ID allocator scoped to one
 * document render (`cau-chuyen-<slug>`, with `-2`, `-3`, ... for duplicates).
 */
export function createHeadingIdGenerator(): (text: string) => string {
  const used = new Set<string>()
  return (text: string): string => {
    const base = `${STORY_HEADING_ID_PREFIX}${slugifyHeading(text)}`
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
 * Parses a CommonMark opening code fence (` ``` ` or `~~~`) in strict `O(n)` time.
 */
function parseFenceOpen(line: string): { char: "`" | "~"; length: number } | null {
  let i = 0
  while (i < line.length && i < 3 && line.charCodeAt(i) === 32) i += 1
  const ch = line[i]
  if (ch !== "`" && ch !== "~") return null

  let run = 0
  while (i + run < line.length && line[i + run] === ch) run += 1
  if (run < 3) return null

  if (ch === "`" && line.indexOf("`", i + run) !== -1) return null
  return { char: ch, length: run }
}

/**
 * Checks whether `line` closes `fence` in strict `O(n)` time.
 */
function isFenceClose(line: string, fence: { char: "`" | "~"; length: number }): boolean {
  let i = 0
  while (i < line.length && i < 3 && line.charCodeAt(i) === 32) i += 1

  let run = 0
  while (i + run < line.length && line[i + run] === fence.char) run += 1
  if (run < fence.length) return false

  for (let j = i + run; j < line.length; j += 1) {
    const code = line.charCodeAt(j)
    if (code !== 32 && code !== 9) return false
  }
  return true
}

/**
 * Parses an ATX `h2` or `h3` heading line and strips any optional CommonMark
 * closing `#` sequence in strict `O(n)` time (no backtracking regexes).
 */
function parseAtxHeading(line: string): { level: 2 | 3; rawContent: string } | null {
  let i = 0
  while (i < line.length && i < 3 && line.charCodeAt(i) === 32) i += 1

  let hashes = 0
  while (i + hashes < line.length && line.charCodeAt(i + hashes) === 35) hashes += 1
  if (hashes !== 2 && hashes !== 3) return null

  let contentStart = i + hashes
  if (contentStart < line.length) {
    const afterHash = line.charCodeAt(contentStart)
    if (afterHash !== 32 && afterHash !== 9) return null
    while (contentStart < line.length) {
      const code = line.charCodeAt(contentStart)
      if (code !== 32 && code !== 9) break
      contentStart += 1
    }
  }

  let end = line.length
  while (end > contentStart) {
    const code = line.charCodeAt(end - 1)
    if (code !== 32 && code !== 9) break
    end -= 1
  }

  // Strip optional CommonMark closing `#` run only when preceded by space/tab or start of content.
  const endBeforeHashes = end
  while (end > contentStart && line.charCodeAt(end - 1) === 35) end -= 1
  if (end < endBeforeHashes) {
    if (end === contentStart || line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9) {
      while (end > contentStart) {
        const code = line.charCodeAt(end - 1)
        if (code !== 32 && code !== 9) break
        end -= 1
      }
    } else {
      end = endBeforeHashes
    }
  }

  return {
    level: hashes as 2 | 3,
    rawContent: line.slice(contentStart, end),
  }
}

type DelimiterKind = "**" | "__" | "~~" | "*" | "_"

function stripEmphasisLinear(text: string, literalFlags: Uint8Array | null): string {
  const m = text.length
  if (m === 0) return ""

  const removed = new Uint8Array(m)
  const stacks: Record<DelimiterKind, number[]> = {
    "**": [],
    __: [],
    "~~": [],
    "*": [],
    _: [],
  }

  const isDelimAt = (idx: number, code: number) =>
    idx < m && (literalFlags === null || literalFlags[idx] === 0) && text.charCodeAt(idx) === code

  for (let i = 0; i < m;) {
    if (literalFlags !== null && literalFlags[i] === 1) {
      i += 1
      continue
    }

    const code = text.charCodeAt(i)

    // `*` (42), `_` (95), `~` (126)
    if (code === 42) {
      // Handle `***` (combined bold + italic) cleanly before `**` / `*`.
      if (isDelimAt(i + 1, 42) && isDelimAt(i + 2, 42)) {
        const singleStack = stacks["*"]
        const doubleStack = stacks["**"]
        if (singleStack.length > 0 && doubleStack.length > 0) {
          const lastSingle = singleStack[singleStack.length - 1]
          const lastDouble = doubleStack[doubleStack.length - 1]
          if (lastSingle > lastDouble && i > lastSingle + 1 && i + 1 > lastDouble + 2) {
            singleStack.pop()
            doubleStack.pop()
            removed[lastSingle] = 1
            removed[lastDouble] = 1
            removed[lastDouble + 1] = 1
            removed[i] = 1
            removed[i + 1] = 1
            removed[i + 2] = 1
            i += 3
            continue
          }
          if (lastDouble > lastSingle && i > lastDouble + 2 && i + 2 > lastSingle + 1) {
            doubleStack.pop()
            singleStack.pop()
            removed[lastDouble] = 1
            removed[lastDouble + 1] = 1
            removed[lastSingle] = 1
            removed[i] = 1
            removed[i + 1] = 1
            removed[i + 2] = 1
            i += 3
            continue
          }
        }
        doubleStack.push(i)
        singleStack.push(i + 2)
        i += 3
        continue
      }

      if (isDelimAt(i + 1, 42)) {
        const stack = stacks["**"]
        if (stack.length > 0 && i > stack[stack.length - 1] + 2) {
          const open = stack.pop()!
          removed[open] = 1
          removed[open + 1] = 1
          removed[i] = 1
          removed[i + 1] = 1
        } else {
          stack.push(i)
        }
        i += 2
        continue
      }

      const stack = stacks["*"]
      if (stack.length > 0 && i > stack[stack.length - 1] + 1) {
        const open = stack.pop()!
        removed[open] = 1
        removed[i] = 1
      } else {
        stack.push(i)
      }
      i += 1
      continue
    }

    if (code === 126 && isDelimAt(i + 1, 126)) {
      const stack = stacks["~~"]
      if (stack.length > 0 && i > stack[stack.length - 1] + 2) {
        const open = stack.pop()!
        removed[open] = 1
        removed[open + 1] = 1
        removed[i] = 1
        removed[i + 1] = 1
      } else {
        stack.push(i)
      }
      i += 2
      continue
    }

    if (code === 95) {
      if (isDelimAt(i + 1, 95)) {
        const stack = stacks.__
        const canClose = i + 2 >= m || !isWordCharCode(text.charCodeAt(i + 2))
        const canOpen = i === 0 || !isWordCharCode(text.charCodeAt(i - 1))
        if (canClose && stack.length > 0 && i > stack[stack.length - 1] + 2) {
          const open = stack.pop()!
          removed[open] = 1
          removed[open + 1] = 1
          removed[i] = 1
          removed[i + 1] = 1
        } else if (canOpen) {
          stack.push(i)
        }
        i += 2
        continue
      }

      const stack = stacks._
      const canClose = i + 1 >= m || !isWordCharCode(text.charCodeAt(i + 1))
      const canOpen = i === 0 || !isWordCharCode(text.charCodeAt(i - 1))
      if (canClose && stack.length > 0 && i > stack[stack.length - 1] + 1) {
        const open = stack.pop()!
        removed[open] = 1
        removed[i] = 1
      } else if (canOpen) {
        stack.push(i)
      }
      i += 1
      continue
    }

    i += 1
  }

  // Emit kept slices in one linear pass (avoids O(n) single-char concatenations).
  const chunks: string[] = []
  let runStart = -1
  for (let i = 0; i < m; i += 1) {
    if (removed[i] === 0) {
      if (runStart === -1) runStart = i
    } else if (runStart !== -1) {
      chunks.push(text.slice(runStart, i))
      runStart = -1
    }
  }
  if (runStart !== -1) chunks.push(text.slice(runStart, m))
  return chunks.join("")
}

/**
 * Strips inline Markdown syntax (images, links, code spans, emphasis,
 * strikethrough, and ASCII punctuation escapes) in strict `O(n)` worst-case
 * time so adversarial 50 KB inputs can never trigger quadratic ReDoS.
 */
function stripInlineMarkdown(raw: string): string {
  const n = raw.length
  if (n === 0) return ""

  const hasBackslash = raw.includes("\\")
  const hasBacktick = raw.includes("`")
  const hasLinkSyntax = raw.includes("[") && raw.includes("]")
  const hasEmphasis = raw.includes("*") || raw.includes("_") || raw.includes("~")

  if (!hasBackslash && !hasBacktick && !hasLinkSyntax) {
    const stripped = hasEmphasis ? stripEmphasisLinear(raw, null) : raw
    return stripped.replace(/\s+/g, " ").trim()
  }

  // Precompute escaped positions (`\<ascii-punct>`) only when backslashes are present.
  let escaped: Uint8Array | null = null
  if (hasBackslash) {
    escaped = new Uint8Array(n)
    for (let i = 0; i < n; i += 1) {
      if (raw.charCodeAt(i) === 92 && i + 1 < n && ASCII_PUNCTUATION.has(raw[i + 1])) {
        escaped[i + 1] = 1
        i += 1
      }
    }
  }

  // Pre-index contiguous unescaped backtick runs by length for O(1) amortized matching.
  let backtickRunsByLen: Map<number, number[]> | null = null
  let backtickCursorByLen: Map<number, number> | null = null
  if (hasBacktick) {
    backtickRunsByLen = new Map<number, number[]>()
    backtickCursorByLen = new Map<number, number>()
    for (let i = 0; i < n;) {
      if (raw.charCodeAt(i) === 96 && (escaped === null || escaped[i] === 0)) {
        const start = i
        while (i < n && raw.charCodeAt(i) === 96 && (escaped === null || escaped[i] === 0)) i += 1
        const runLen = i - start
        const list = backtickRunsByLen.get(runLen)
        if (list) {
          list.push(start)
        } else {
          backtickRunsByLen.set(runLen, [start])
        }
      } else {
        i += 1
      }
    }
  }

  // Precompute next unescaped `[`, `]`, and `)` indices only when both `[` and `]` exist.
  let nextOpenBracket: Int32Array | null = null
  let nextCloseBracket: Int32Array | null = null
  let nextCloseParen: Int32Array | null = null
  if (hasLinkSyntax) {
    nextOpenBracket = new Int32Array(n)
    nextCloseBracket = new Int32Array(n)
    nextCloseParen = new Int32Array(n)
    let openBracketIdx = -1
    let closeBracketIdx = -1
    let closeParenIdx = -1
    for (let i = n - 1; i >= 0; i -= 1) {
      if (escaped === null || escaped[i] === 0) {
        const code = raw.charCodeAt(i)
        if (code === 91) openBracketIdx = i
        else if (code === 93) closeBracketIdx = i
        else if (code === 41) closeParenIdx = i
      }
      nextOpenBracket[i] = openBracketIdx
      nextCloseBracket[i] = closeBracketIdx
      nextCloseParen[i] = closeParenIdx
    }
  }

  // Pass 1: unwrap escapes, code spans, images, and links in strict O(n) time.
  const chunks: string[] = []
  const literalFlags = hasEmphasis ? new Uint8Array(n) : null
  let outLen = 0
  const skipTo = new Map<number, number>()

  const pushSlice = (start: number, end: number, isLit: boolean) => {
    if (end <= start) return
    chunks.push(raw.slice(start, end))
    if (literalFlags !== null && isLit) {
      literalFlags.fill(1, outLen, outLen + (end - start))
    }
    outLen += end - start
  }

  let plainStart = -1
  const flushPlain = (end: number) => {
    if (plainStart !== -1) {
      pushSlice(plainStart, end, false)
      plainStart = -1
    }
  }

  for (let i = 0; i < n;) {
    const jump = skipTo.get(i)
    if (jump !== undefined) {
      flushPlain(i)
      i = jump
      continue
    }

    const code = raw.charCodeAt(i)

    // Backslash escape of ASCII punctuation.
    if (hasBackslash && code === 92 && i + 1 < n && ASCII_PUNCTUATION.has(raw[i + 1])) {
      flushPlain(i)
      pushSlice(i + 1, i + 2, true)
      i += 2
      continue
    }

    // Inline code span.
    if (hasBacktick && code === 96) {
      flushPlain(i)
      let runEnd = i
      while (runEnd < n && raw.charCodeAt(runEnd) === 96 && (escaped === null || escaped[runEnd] === 0)) runEnd += 1
      const runLen = runEnd - i
      const runs = backtickRunsByLen!.get(runLen)
      let cursor = backtickCursorByLen!.get(runLen) ?? 0
      if (runs) {
        while (cursor < runs.length && runs[cursor] <= i) cursor += 1
        backtickCursorByLen!.set(runLen, cursor)
      }
      if (runs && cursor < runs.length) {
        const closeStart = runs[cursor]
        backtickCursorByLen!.set(runLen, cursor + 1)
        let innerStart = runEnd
        let innerEnd = closeStart
        if (innerEnd - innerStart >= 2 && raw.charCodeAt(innerStart) === 32 && raw.charCodeAt(innerEnd - 1) === 32) {
          let allSpaces = true
          for (let k = innerStart; k < innerEnd; k += 1) {
            if (raw.charCodeAt(k) !== 32) {
              allSpaces = false
              break
            }
          }
          if (!allSpaces) {
            innerStart += 1
            innerEnd -= 1
          }
        }
        pushSlice(innerStart, innerEnd, true)
        i = closeStart + runLen
        continue
      }
      pushSlice(i, runEnd, true)
      i = runEnd
      continue
    }

    // Images (`![alt](url)`, `![alt][ref]`) and links (`[label](url)`, `[label][ref]`).
    if (hasLinkSyntax) {
      const isImage =
        code === 33 && i + 1 < n && raw.charCodeAt(i + 1) === 91 && (escaped === null || escaped[i + 1] === 0)
      const isLink = code === 91
      if (isImage || isLink) {
        const labelStart = isImage ? i + 2 : i + 1
        const closeBracket = labelStart < n ? nextCloseBracket![labelStart] : -1
        const nextOpen = labelStart < n ? nextOpenBracket![labelStart] : -1
        const leafBrackets = closeBracket !== -1 && (nextOpen === -1 || nextOpen > closeBracket)
        if (leafBrackets) {
          const after = closeBracket + 1
          let matchedEnd = -1
          if (after < n && raw.charCodeAt(after) === 40 && (escaped === null || escaped[after] === 0)) {
            const closeParen = after + 1 < n ? nextCloseParen![after + 1] : -1
            if (closeParen !== -1) matchedEnd = closeParen + 1
          } else if (after < n && raw.charCodeAt(after) === 91 && (escaped === null || escaped[after] === 0)) {
            const closeRef = after + 1 < n ? nextCloseBracket![after + 1] : -1
            if (closeRef !== -1) matchedEnd = closeRef + 1
          }

          if (matchedEnd !== -1) {
            if (isImage) {
              flushPlain(i)
              // Unwrap images to empty text (matches Markdown's disallowedElements={["img"]} unwrapDisallowed).
              i = matchedEnd
              continue
            }
            if (closeBracket > labelStart) {
              flushPlain(i)
              skipTo.set(closeBracket, matchedEnd)
              i = labelStart
              continue
            }
          }
        }
      }
    }

    if (plainStart === -1) plainStart = i
    i += 1
  }
  flushPlain(n)

  const pass1Text = chunks.join("")
  const pass2Text = hasEmphasis ? stripEmphasisLinear(pass1Text, literalFlags) : pass1Text
  return pass2Text.replace(/\s+/g, " ").trim()
}

/**
 * Extracts `h2` and `h3` headings from Markdown source into deterministic,
 * collision-safe, namespaced table-of-contents entries while ignoring fenced
 * code blocks. Runs in strict `O(n)` time on adversarial inputs.
 */
export function extractStoryToc(markdown: string): StoryTocItem[] {
  if (!markdown) return []

  const items: StoryTocItem[] = []
  const nextHeadingId = createHeadingIdGenerator()
  const lines = markdown.split(/\r?\n/)

  let fence: { char: "`" | "~"; length: number } | null = null

  for (const line of lines) {
    if (fence) {
      if (isFenceClose(line, fence)) {
        fence = null
      }
      continue
    }

    const opened = parseFenceOpen(line)
    if (opened) {
      fence = opened
      continue
    }

    const heading = parseAtxHeading(line)
    if (!heading) continue

    const text = stripInlineMarkdown(heading.rawContent)
    if (!text) continue

    items.push({
      id: nextHeadingId(text),
      text,
      level: heading.level,
    })
  }

  return items
}
