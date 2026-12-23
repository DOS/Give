import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"

import ts from "typescript"
import { describe, expect, it } from "vitest"

import { DEMO_STATEMENT_FILTERS, filterDemoStatementRows, type DemoStatementRow } from "./demo-campaign-shared"

const WEB_SRC_DIR = resolve(__dirname, "..")
const DATASET_MODULE_PATH = resolve(__dirname, "demo-campaign.ts")
const SHARED_MODULE_PATH = resolve(__dirname, "demo-campaign-shared.ts")

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath))
      continue
    }
    if (!/\.(?:ts|tsx)$/.test(entry.name)) continue
    if (/\.(?:test|spec)\.(?:ts|tsx)$/.test(entry.name)) continue
    results.push(fullPath)
  }
  return results
}

function parseSourceFile(filePath: string): ts.SourceFile {
  const sourceText = readFileSync(filePath, "utf8")
  const scriptKind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  return ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKind)
}

function hasUseClientDirective(sf: ts.SourceFile): boolean {
  for (const stmt of sf.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isStringLiteral(stmt.expression)) {
      break
    }
    if (stmt.expression.text === "use client") {
      return true
    }
  }
  return false
}

function getRuntimeModuleSpecifiers(sf: ts.SourceFile): string[] {
  const specifiers: string[] = []

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      if (!clause) {
        // Side-effect import: `import "./foo"`
        specifiers.push(node.moduleSpecifier.text)
      } else if (!clause.isTypeOnly) {
        const hasDefault = Boolean(clause.name)
        const bindings = clause.namedBindings
        const hasRuntimeNamed =
          !bindings || ts.isNamespaceImport(bindings) || bindings.elements.some((element) => !element.isTypeOnly)
        if (hasDefault || hasRuntimeNamed) {
          specifiers.push(node.moduleSpecifier.text)
        }
      }
      return
    }

    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) {
        const clause = node.exportClause
        const hasRuntimeExport =
          !clause || ts.isNamespaceExport(clause) || clause.elements.some((element) => !element.isTypeOnly)
        if (hasRuntimeExport) {
          specifiers.push(node.moduleSpecifier.text)
        }
      }
      return
    }

    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const firstArg = node.arguments[0]
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require"
      if (
        (isDynamicImport || isRequire) &&
        (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg))
      ) {
        specifiers.push(firstArg.text)
      }
    }

    ts.forEachChild(node, visit)
  }

  ts.forEachChild(sf, visit)
  return specifiers
}

function resolveLocalModule(fromFile: string, specifier: string): string | null {
  let basePath: string | null = null
  if (specifier.startsWith("@/")) {
    basePath = resolve(WEB_SRC_DIR, specifier.slice(2))
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    basePath = resolve(dirname(fromFile), specifier)
  } else {
    return null
  }

  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    resolve(basePath, "index.ts"),
    resolve(basePath, "index.tsx"),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  }
  return null
}

describe("demo-campaign client bundle isolation (DOS/Give#1168)", () => {
  it("prevents every 'use client' module in apps/web/src from importing runtime values from demo-campaign.ts (directly or transitively)", () => {
    const allFiles = collectSourceFiles(WEB_SRC_DIR)
    const parsedCache = new Map<string, ts.SourceFile>()
    const runtimeDepsCache = new Map<string, string[]>()

    const getParsed = (filePath: string): ts.SourceFile => {
      let sf = parsedCache.get(filePath)
      if (!sf) {
        sf = parseSourceFile(filePath)
        parsedCache.set(filePath, sf)
      }
      return sf
    }

    const getResolvedRuntimeDeps = (filePath: string): string[] => {
      let deps = runtimeDepsCache.get(filePath)
      if (!deps) {
        deps = getRuntimeModuleSpecifiers(getParsed(filePath))
          .map((specifier) => resolveLocalModule(filePath, specifier))
          .filter((resolved): resolved is string => resolved !== null)
        runtimeDepsCache.set(filePath, deps)
      }
      return deps
    }

    const clientFiles = allFiles.filter((filePath) => hasUseClientDirective(getParsed(filePath)))
    expect(clientFiles.length).toBeGreaterThan(0)

    const violations: string[] = []

    for (const entryFile of clientFiles) {
      const visited = new Set<string>([entryFile])
      const queue: Array<{ file: string; chain: string[] }> = [{ file: entryFile, chain: [entryFile] }]

      while (queue.length > 0) {
        const current = queue.shift()!
        for (const dep of getResolvedRuntimeDeps(current.file)) {
          if (dep === DATASET_MODULE_PATH) {
            const chainLabels = [...current.chain, dep].map((p) => relative(WEB_SRC_DIR, p))
            violations.push(chainLabels.join(" -> "))
            continue
          }
          if (!visited.has(dep)) {
            visited.add(dep)
            queue.push({ file: dep, chain: [...current.chain, dep] })
          }
        }
      }
    }

    expect(violations).toEqual([])
  })

  it("keeps demo-campaign-shared.ts free of sample datasets, Supabase/server imports, and lightweight", () => {
    const sharedSource = readFileSync(SHARED_MODULE_PATH, "utf8")
    expect(statSync(SHARED_MODULE_PATH).size).toBeLessThan(25 * 1024)
    expect(sharedSource).not.toMatch(/from\s+["'](?:@\/lib\/|\.\.?\/)demo-campaign(?:\.ts)?["']/)
    expect(sharedSource).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(sharedSource).not.toMatch(/from\s+["']@\/server\//)
    expect(sharedSource).not.toContain("SAMPLE_CAMPAIGNS")
    expect(sharedSource).not.toContain("BAN_MAY_")
    expect(sharedSource).not.toContain("BUA_COM_")
    expect(sharedSource).not.toContain("NHIP_CAU_")
    expect(sharedSource).not.toContain("ANH_SANG_")
    expect(sharedSource).not.toContain("KY_SU_")
    expect(sharedSource).not.toContain("LANG_GOM_")

    const showcaseSource = readFileSync(resolve(WEB_SRC_DIR, "app/trai-nghiem/DemoShowcase.tsx"), "utf8")
    expect(showcaseSource).toContain('from "@/lib/demo-campaign-shared"')
    expect(showcaseSource).not.toContain("= DEMO_CAMPAIGN")
  })

  it("exposes plain-Vietnamese statement filter labels and matches amount queries (DOS/Give#1183)", () => {
    expect(DEMO_STATEMENT_FILTERS.map((f) => f.label)).toEqual([
      "Tất cả",
      "Tiền ủng hộ",
      "Doanh nghiệp tặng thêm",
      "Đã chi",
      "Chờ xác nhận",
    ])

    const sampleRows: DemoStatementRow[] = [
      {
        id: "r1",
        refCode: "GV-DEMO-001",
        bookedAt: "2026-03-10T08:00:00Z",
        direction: "in",
        category: "community_in",
        reconciliationStatus: "reconciled",
        amountVnd: 500_000,
        counterpartyLabel: "Nguyễn Minh Anh",
        memo: "GV-DEMO-001 UNG HO",
        milestoneId: null,
        voucherCode: null,
        auditNote: "Đã khớp mã",
      },
      {
        id: "r2",
        refCode: "GV-DEMO-002",
        bookedAt: "2026-03-10T09:00:00Z",
        direction: "in",
        category: "community_in",
        reconciliationStatus: "reconciled",
        amountVnd: 5_000_000,
        counterpartyLabel: "Trần Quốc Bảo",
        memo: "GV-DEMO-002 UNG HO",
        milestoneId: null,
        voucherCode: null,
        auditNote: "Đã khớp mã",
      },
      {
        id: "r3",
        refCode: "GV-DEMO-003",
        bookedAt: "2026-03-10T10:00:00Z",
        direction: "in",
        category: "sponsor_match",
        reconciliationStatus: "reconciled",
        amountVnd: 50_000_000,
        counterpartyLabel: "Công ty Mẫu",
        memo: "GV-DEMO-003 DOI UNG",
        milestoneId: null,
        voucherCode: null,
        auditNote: "Đã khớp mã",
      },
    ]

    expect(filterDemoStatementRows(sampleRows, "all", "500000").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "500.000").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "500.000 ₫").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "500.000đ").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "500.000 d").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "500000 VND").map((r) => r.id)).toEqual(["r1"])
    expect(filterDemoStatementRows(sampleRows, "all", "002").map((r) => r.id)).toEqual(["r2"])
    expect(filterDemoStatementRows(sampleRows, "all", "999999")).toHaveLength(0)
  })
})
