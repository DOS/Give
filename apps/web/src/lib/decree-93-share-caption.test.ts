import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { describe, expect, it } from "vitest"

import { DECREE_93_CRITERIA, evaluateDecree93Checklist } from "./decree-93-checklist"
import {
  buildDecree93ReadinessCaption,
  DECREE_93_SHARE_CANONICAL_ORIGIN,
  DECREE_93_SHARE_TITLE_MAX,
  sanitizeDecree93ShareOrigin,
  scrubDecree93CaptionTitle,
} from "./decree-93-share-caption"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]
const SERVICE_CLIENT = join(SRC, "lib", "supabase.ts")
const SERVER_DIR = join(SRC, "server") + sep

const BANNED_JARGON_RULES: readonly { label: string; pattern: RegExp }[] = [
  { label: "NAPAS", pattern: /\bNAPAS\b/i },
  { label: "BIN", pattern: /\bBIN\s|\bBIN\b/ },
  { label: "DOSafe", pattern: /DOSafe/i },
  { label: "Tingee", pattern: /Tingee/i },
  { label: "DOS Claw", pattern: /DOS\s*Claw/i },
  { label: "AER", pattern: /\bAER\b/ },
  { label: "bốn mắt", pattern: /bốn mắt/i },
  { label: "4 lớp", pattern: /4 lớp/i },
  { label: "gemini-", pattern: /gemini-/i },
  { label: "Đăng nhập bằng DOS.Me", pattern: /Đăng nhập bằng DOS\.Me/i },
  { label: "0% giữ tiền", pattern: /0%\s*giữ\s*(?:hộ\s*)?tiền/i },
]

function runtimeImports(source: string): string[] {
  const specifiers: string[] = []
  const statement = /^\s*(import|export)\s+(type\s+)?[\w$*{},\s]*?from\s+["']([^"']+)["']/gm
  for (const match of source.matchAll(statement)) if (!match[2]) specifiers.push(match[3])
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specifiers.push(match[1])
  for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specifiers.push(match[1])
  return specifiers
}

function resolveImport(from: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2))
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier)
  else return null
  for (const extension of ["", ...EXTENSIONS]) {
    const path = base + extension
    if (existsSync(path) && statSync(path).isFile()) return path
  }
  throw new Error(`${relative(SRC, from)}: cannot resolve ${specifier}`)
}

function reachable(entry: string): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]])
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      const target = resolveImport(file, specifier)
      if (target && !chains.has(target)) {
        chains.set(target, [...chains.get(file)!, target])
        queue.push(target)
      }
    }
  }
  return chains
}

function extractVisibleStrings(source: string, fileName: string): { line: number; text: string }[] {
  const scriptKind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKind)
  const results: { line: number; text: string }[] = []

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isJsxText(node)) {
      const normalized = node.getText(sf).replace(/\s+/g, " ").trim()
      if (normalized) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        results.push({ line: line + 1, text: normalized })
      }
      return
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      let insideType = false
      let cur: ts.Node | undefined = node.parent
      while (cur) {
        if (ts.isTypeNode(cur)) {
          insideType = true
          break
        }
        cur = cur.parent
      }
      if (!insideType) {
        const normalized = node.text.replace(/\s+/g, " ").trim()
        if (normalized) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          results.push({ line: line + 1, text: normalized })
        }
      }
      return
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return results
}

describe("decree-93-share-caption (Give v112D, DOS/Give#1516)", () => {
  it("handles 0/10, partial (1-9/10), and 10/10 tiers cleanly with all 3 phase scores and canonical links", () => {
    // 0/10 tier
    const zeroCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist([]),
    })
    expect(zeroCaption).toContain("0/10 tiêu chí")
    expect(zeroCaption).toContain("đang bắt đầu tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP")
    expect(zeroCaption).toContain("Trước vận động 0/3 · Trong vận động 0/3 · Giải ngân & Công khai 0/4")
    expect(zeroCaption).toContain("https://give.vn/nghi-dinh-93")
    expect(zeroCaption).toContain("https://give.vn/kiem-tra")
    expect(zeroCaption).not.toContain("\u2014")
    expect(detectTextPiiKinds(zeroCaption)).toEqual([])
    expect(containsGvCode(zeroCaption)).toBe(false)

    // Partial tier: 1/10, 7/10, and 9/10
    const oneCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist([DECREE_93_CRITERIA[0]!.id]),
    })
    expect(oneCaption).toContain("đã tự rà soát 1/10 tiêu chí tham khảo theo Nghị định 93/2021/NĐ-CP")
    expect(oneCaption).toContain("Trước vận động 1/3 · Trong vận động 0/3 · Giải ngân & Công khai 0/4")
    expect(oneCaption).toContain("9/10 tiêu chí còn lại")
    expect(detectTextPiiKinds(oneCaption)).toEqual([])

    const sevenCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 7).map((item) => item.id)),
      campaignTitle: "Áo ấm vùng cao mùa đông 2026",
    })
    expect(sevenCaption).toContain('cho "Áo ấm vùng cao mùa đông 2026"')
    expect(sevenCaption).toContain("đã tự rà soát 7/10 tiêu chí tham khảo theo Nghị định 93/2021/NĐ-CP")
    expect(sevenCaption).toContain("Trước vận động 3/3 · Trong vận động 3/3 · Giải ngân & Công khai 1/4")
    expect(sevenCaption).toContain("3/10 tiêu chí còn lại")
    expect(sevenCaption).not.toContain("\u2014")
    expect(detectTextPiiKinds(sevenCaption)).toEqual([])

    const nineCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 9).map((item) => item.id)),
    })
    expect(nineCaption).toContain("đã tự rà soát 9/10 tiêu chí tham khảo theo Nghị định 93/2021/NĐ-CP")
    expect(nineCaption).toContain("1/10 tiêu chí còn lại")
    expect(detectTextPiiKinds(nineCaption)).toEqual([])

    // 10/10 tier
    const fullCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist(DECREE_93_CRITERIA.map((item) => item.id)),
      campaignTitle: "Xây 2 phòng học điểm trường 2026 - 2027",
    })
    expect(fullCaption).toContain('cho "Xây 2 phòng học điểm trường 2026 - 2027"')
    expect(fullCaption).toContain("đã hoàn tất 10/10 tiêu chí tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP")
    expect(fullCaption).toContain("Trước vận động 3/3 · Trong vận động 3/3 · Giải ngân & Công khai 4/4")
    expect(fullCaption).not.toContain("tiêu chí còn lại")
    expect(fullCaption).not.toContain("\u2014")
    expect(fullCaption).toContain("https://give.vn/nghi-dinh-93")
    expect(fullCaption).toContain("https://give.vn/kiem-tra")
    expect(detectTextPiiKinds(fullCaption)).toEqual([])
    expect(containsGvCode(fullCaption)).toBe(false)
  })

  it("enforces strict #1208 & Decree 93 legal neutrality across every score tier", () => {
    const tiers = [
      evaluateDecree93Checklist([]),
      evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 5).map((item) => item.id)),
      evaluateDecree93Checklist(DECREE_93_CRITERIA.map((item) => item.id)),
    ]

    for (const evaluation of tiers) {
      const caption = buildDecree93ReadinessCaption({ evaluation })
      expect(caption).toContain("tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP")
      expect(caption).toContain("không phải chứng nhận pháp lý hay xác nhận của cơ quan nhà nước")
      expect(caption).toContain("không thay thế tư vấn pháp lý chính thức")
      expect(caption).not.toMatch(/chứng nhận chính thức|được cấp phép|đã được duyệt pháp lý/i)
      expect(caption).not.toMatch(/khấu trừ thuế|TT\s*96\/2015|20%\s*TNDN/i)
      for (const rule of BANNED_JARGON_RULES) {
        expect(caption, `matched banned jargon ${rule.label}`).not.toMatch(rule.pattern)
      }
    }
  })

  it("enforces strict Decree 13 zero-PII scrubbing on compound PII tokens while preserving benign VND amounts, dates, and year-count phrases", () => {
    // Preserves legitimate campaign titles, year ranges, year-count phrases, dates, and formatted/unformatted VND amounts
    expect(scrubDecree93CaptionTitle("Áo ấm vùng cao 2026")).toBe("Áo ấm vùng cao 2026")
    expect(scrubDecree93CaptionTitle("Xây cầu 150.000.000 ₫ năm 2026 - 2027")).toBe(
      "Xây cầu 150.000.000 ₫ năm 2026 - 2027"
    )
    expect(scrubDecree93CaptionTitle("Xây cầu 150000000 đồng")).toBe("Xây cầu 150000000 đồng")
    expect(scrubDecree93CaptionTitle("Áo ấm 2026-2027 500 suất")).toBe("Áo ấm 2026-2027 500 suất")
    expect(scrubDecree93CaptionTitle("Cứu trợ đợt 15/12/2026")).toBe("Cứu trợ đợt 15/12/2026")

    // Scrubs intact compound PII tokens without leaving partial digit fragments behind
    const compoundPiiCases: readonly [string, string][] = [
      ["Áo ấm 190345–6789012", "Áo ấm"],
      ["Áo ấm 079203–0012345", "Áo ấm"],
      ["Áo ấm 0912345–678", "Áo ấm"],
      ["Áo ấm (028) 38225678", "Áo ấm"],
      ["Áo ấm (091) 2345678", "Áo ấm"],
      ["Áo ấm +84 (0) 912 345 678", "Áo ấm"],
      ["Áo ấm 0912345🌱678", "Áo ấm"],
      ["Áo ấm 190345🌱6789012", "Áo ấm"],
      ["Áo ấm 190345/6789012", "Áo ấm"],
      ['Áo ấm 091"2345678"', "Áo ấm"],
      ["Áo ấm 0792****1234", "Áo ấm"],
      ["Áo ấm 09****678", "Áo ấm"],
      ["Áo ấm 0912 - **** - 67890", "Áo ấm"],
      ["Áo ấm 0912.****.12", "Áo ấm"],
      ["Áo ấm 0912–••••–123456", "Áo ấm"],
      ["Áo ấm ••••12", "Áo ấm"],
      ["Áo ấm 09.12.12.2026", "Áo ấm"],
    ]

    for (const [rawTitle, expected] of compoundPiiCases) {
      const scrubbed = scrubDecree93CaptionTitle(rawTitle)
      expect(scrubbed, rawTitle).toBe(expected)
      expect(detectTextPiiKinds(scrubbed), rawTitle).toEqual([])
      expect(scrubbed, rawTitle).not.toMatch(/\d/)
    }

    // Scrubs labeled phones, CCCDs, bank accounts, emails, emoji/keycap phones, GV codes, URLs, and vendor jargon
    const dirtySamples = [
      "Áo ấm 2026 LH 0912 345 678",
      "Áo ấm 2026 (+84) 912-345-678",
      "Áo ấm 2026 ĐT 09.12.12.2026",
      "Áo ấm 2026 ĐT 028 3822 5678",
      "Áo ấm 2026 CCCD 079203001234",
      "Áo ấm 2026 CMND 123-456-789",
      "Áo ấm 2026 STK 12345678",
      "Áo ấm 2026 Vietcombank 19034567890123",
      "Áo ấm 2026 Techcombank 1903 6888 9990 12",
      "Áo ấm 2026 Email an.nguyen@tochuc.org.vn",
      "Áo ấm 2026 0912🌱345678",
      "Áo ấm 2026 0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣",
      "Áo ấm 2026 GV-DEMO-204 GVA7K3M9P",
      "Áo ấm 2026 https://evil.example/phish Tingee NAPAS DOSafe",
    ]

    for (const rawTitle of dirtySamples) {
      const scrubbed = scrubDecree93CaptionTitle(rawTitle)
      expect(detectTextPiiKinds(scrubbed), rawTitle).toEqual([])
      expect(containsGvCode(scrubbed), rawTitle).toBe(false)
      expect(scrubbed, rawTitle).not.toContain("••••")
      expect(scrubbed, rawTitle).not.toContain("[đã ẩn")
      expect(scrubbed, rawTitle).not.toMatch(
        /0912|345|678|079203|1903|tochuc\.org\.vn|evil\.example|Tingee|NAPAS|DOSafe/i
      )
      expect(scrubbed, rawTitle).toContain("Áo ấm 2026")
    }

    // Pure-PII title collapses to empty string and omits quotes from caption
    expect(scrubDecree93CaptionTitle("0912345678 an@example.com 19034567890123")).toBe("")
    const purePiiCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist([]),
      campaignTitle: "0912345678 an@example.com 19034567890123",
    })
    expect(purePiiCaption).not.toContain('""')
    expect(detectTextPiiKinds(purePiiCaption)).toEqual([])

    // Over-long title is bounded cleanly
    const longTitle = `Áo ấm vùng cao ${"mùa đông ".repeat(40)}`
    expect([...scrubDecree93CaptionTitle(longTitle)].length).toBeLessThanOrEqual(DECREE_93_SHARE_TITLE_MAX)

    // Extra Mẫu 1/2 fields forced via untyped cast are structurally ignored
    const untrustedInput = {
      evaluation: evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 4).map((item) => item.id)),
      campaignTitle: "Bữa cơm cho em 2026",
      organizerName: "Nguyễn Văn An",
      bankAccountInfo: "19034567890123 - Techcombank - NGUYEN VAN AN",
      targetLocality: "Xã Mường Tè, Tỉnh Lai Châu",
      phone: "0988777666",
      address: "123 Lê Lợi, Quận 1",
    } as Parameters<typeof buildDecree93ReadinessCaption>[0]

    const caption = buildDecree93ReadinessCaption(untrustedInput)
    expect(caption).toContain('cho "Bữa cơm cho em 2026"')
    expect(caption).not.toContain("Nguyễn Văn An")
    expect(caption).not.toContain("19034567890123")
    expect(caption).not.toContain("Techcombank")
    expect(caption).not.toContain("Mường Tè")
    expect(caption).not.toContain("0988777666")
    expect(caption).not.toContain("Lê Lợi")
    expect(detectTextPiiKinds(caption)).toEqual([])
  })

  it("sanitizes origins strictly via sanitizeGiveShareOrigin, bounds malformed evaluation numbers, and avoids contradictory phase breakdowns", () => {
    expect(sanitizeDecree93ShareOrigin(undefined)).toBe(DECREE_93_SHARE_CANONICAL_ORIGIN)
    expect(sanitizeDecree93ShareOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeDecree93ShareOrigin("http://give.vn")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("http://localhost:3000")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("https://give-git-feat-metados.vercel.app")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("https://evil.example")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("https://0912345678.give.vn")).toBe("https://give.vn")
    expect(sanitizeDecree93ShareOrigin("https://gva7k3m9p.give.vn")).toBe("https://give.vn")

    const betaCaption = buildDecree93ReadinessCaption({
      evaluation: evaluateDecree93Checklist([]),
      origin: "https://beta.give.vn",
    })
    expect(betaCaption).toContain("https://beta.give.vn/nghi-dinh-93")
    expect(betaCaption).toContain("https://beta.give.vn/kiem-tra")

    // Incomplete/missing phaseScores omits the 3-phase line instead of contradicting the headline
    const clampedCaption = buildDecree93ReadinessCaption({
      evaluation: { score: 99, total: 10, phaseScores: [] },
      origin: "https://evil.example",
    })
    expect(clampedCaption).toContain("10/10 tiêu chí")
    expect(clampedCaption).not.toContain("Trước vận động 0/3")
    expect(clampedCaption).toContain("https://give.vn/nghi-dinh-93")
    expect(clampedCaption).not.toContain("evil.example")

    // Unbounded 9+ digit score/total cannot bypass the fail-closed PII gate
    const hugeMalformedCaption = buildDecree93ReadinessCaption({
      evaluation: { score: 123456789, total: 123456789, phaseScores: [] },
    })
    expect(hugeMalformedCaption).toContain("10/10 tiêu chí")
    expect(hugeMalformedCaption).not.toContain("123456789")
    expect(detectTextPiiKinds(hugeMalformedCaption)).toEqual([])

    // When all 3 phases are present, score/total are derived consistently from phaseScores
    const baseEval = evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 6).map((item) => item.id))
    const mismatchedScoreCaption = buildDecree93ReadinessCaption({
      evaluation: { ...baseEval, score: 10 },
    })
    expect(mismatchedScoreCaption).toContain("6/10 tiêu chí")
    expect(mismatchedScoreCaption).toContain("Trước vận động 3/3 · Trong vận động 3/3 · Giải ngân & Công khai 0/4")
  })

  it("stays 100% client-safe (zero server-only, node:*, ai, supabase service client, or src/server imports)", () => {
    const entry = join(SRC, "lib", "decree-93-share-caption.ts")
    const chains = reachable(entry)
    const offendingFiles = [...chains.entries()]
      .filter(([file]) => file === SERVICE_CLIENT || file.startsWith(SERVER_DIR))
      .map(([, chain]) => chain.map((file) => relative(SRC, file)).join(" -> "))
    expect(offendingFiles).toEqual([])

    const offendingPackages = [...chains.keys()].flatMap((file) =>
      runtimeImports(readFileSync(file, "utf8"))
        .filter((specifier) => specifier === "server-only" || specifier.startsWith("node:") || specifier === "ai")
        .map((specifier) => `${relative(SRC, file)} -> ${specifier}`)
    )
    expect(offendingPackages).toEqual([])
  })

  it("contains zero banned technical/vendor jargon in decree-93-share-caption.ts and Decree93ChecklistClient.tsx visible strings", () => {
    const surfaces = [
      join(SRC, "lib", "decree-93-share-caption.ts"),
      join(SRC, "app", "nghi-dinh-93", "Decree93ChecklistClient.tsx"),
    ]
    const violations: string[] = []
    for (const filePath of surfaces) {
      const rel = relative(SRC, filePath)
      const source = readFileSync(filePath, "utf8")
      for (const entry of extractVisibleStrings(source, rel)) {
        // Skip the internal PII/bank regex source string that strips bank names from masked tails.
        if (entry.text.includes("Vietcombank|TCB|Techcombank")) continue
        for (const rule of BANNED_JARGON_RULES) {
          if (rule.pattern.test(entry.text)) {
            violations.push(`${rel}:${entry.line} matched "${rule.label}" in ${JSON.stringify(entry.text)}`)
          }
        }
      }
    }
    expect(violations).toEqual([])
  })
})
