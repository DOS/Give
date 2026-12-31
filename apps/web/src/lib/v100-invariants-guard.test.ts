// @vitest-environment happy-dom
/**
 * Permanent Give v100 invariants guard & boundary test suite (DOS/Give#1356):
 * 1. Zero raw Tailwind palette utility classes across all non-test
 *    `apps/web/src/**\/*.tsx` files (semantic tokens only per DESIGN.md).
 * 2. Every `error.tsx` under `apps/web/src/app/` begins with `"use client"`
 *    and never accesses or leaks `error.message` or `error.stack`.
 * 3. Full fail-closed rendering, retry/reset fallback, Vietnamese escape link,
 *    and `<Skeleton>` Server Component coverage for all 6 routes completed in
 *    Give v100A (`/invites/[token]`, `/trai-nghiem/[slug]`,
 *    `/admin/refunds/[id]`, `/admin/reports/comments`,
 *    `/admin/reports/wishes`, `/admin/statements`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, relative, resolve } from "node:path"

import { act, createElement, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import ts from "typescript"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const [
  { default: InviteAcceptErrorPage },
  { default: InviteAcceptLoading },
  { default: DemoCampaignSlugErrorPage },
  { default: AdminCampaignRefundsErrorPage },
  { default: AdminCampaignRefundsLoading },
  { default: AdminCommentReportsErrorPage },
  { default: AdminCommentReportsLoading },
  { default: AdminWishReportsErrorPage },
  { default: AdminWishReportsLoading },
  { default: AdminStatementsErrorPage },
  { default: AdminStatementsLoading },
] = await Promise.all([
  import("../app/invites/[token]/error"),
  import("../app/invites/[token]/loading"),
  import("../app/trai-nghiem/[slug]/error"),
  import("../app/admin/refunds/[id]/error"),
  import("../app/admin/refunds/[id]/loading"),
  import("../app/admin/reports/comments/error"),
  import("../app/admin/reports/comments/loading"),
  import("../app/admin/reports/wishes/error"),
  import("../app/admin/reports/wishes/loading"),
  import("../app/admin/statements/error"),
  import("../app/admin/statements/loading"),
])

const WEB_SRC_DIR = resolve(__dirname, "..")
const WEB_APP_DIR = resolve(WEB_SRC_DIR, "app")

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g

const VENDOR_OR_TECH_JARGON =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls|napas)\b/i

interface PaletteViolation {
  file: string
  line: number
  match: string
}

interface ErrorBoundaryViolation {
  file: string
  line: number
  reason: string
}

function collectFiles(dir: string, predicate: (name: string) => boolean): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, predicate))
      continue
    }
    if (predicate(entry.name)) results.push(fullPath)
  }
  return results.sort()
}

function scanRawTailwindPalette(sourceText: string, fileLabel: string): PaletteViolation[] {
  const sf = ts.createSourceFile(fileLabel, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const violations: PaletteViolation[] = []

  const checkText = (text: string, node: ts.Node) => {
    RAW_TAILWIND_PALETTE_REGEX.lastIndex = 0
    for (const match of text.matchAll(RAW_TAILWIND_PALETTE_REGEX)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
      violations.push({ file: fileLabel, line: line + 1, match: match[0] })
    }
  }

  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      checkText(node.text, node)
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return violations
}

function hasLeadingUseClientDirective(sourceText: string, sf: ts.SourceFile): boolean {
  const firstLine = sourceText.trimStart().split(/\r?\n/, 1)[0]?.trim() ?? ""
  if (!/^["']use client["'];?$/.test(firstLine)) return false
  const firstStmt = sf.statements[0]
  return Boolean(
    firstStmt &&
    ts.isExpressionStatement(firstStmt) &&
    ts.isStringLiteral(firstStmt.expression) &&
    firstStmt.expression.text === "use client"
  )
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let current = expr
  while (true) {
    if (ts.isParenthesizedExpression(current)) {
      current = current.expression
      continue
    }
    if (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current)) {
      current = current.expression
      continue
    }
    return current
  }
}

function getBindingPropertyName(el: ts.BindingElement): string {
  if (el.propertyName) {
    if (ts.isIdentifier(el.propertyName) || ts.isStringLiteral(el.propertyName)) {
      return el.propertyName.text
    }
    return ""
  }
  return ts.isIdentifier(el.name) ? el.name.text : ""
}

function isErrorExpression(expr: ts.Expression, errorAliases: ReadonlySet<string>): boolean {
  const unwrapped = unwrapExpression(expr)
  if (ts.isIdentifier(unwrapped)) {
    return errorAliases.has(unwrapped.text)
  }
  if (ts.isPropertyAccessExpression(unwrapped) && unwrapped.name.text === "error") {
    return true
  }
  return false
}

function scanErrorBoundaryHygiene(sourceText: string, fileLabel: string): ErrorBoundaryViolation[] {
  const sf = ts.createSourceFile(fileLabel, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const violations: ErrorBoundaryViolation[] = []

  if (!hasLeadingUseClientDirective(sourceText, sf)) {
    violations.push({
      file: fileLabel,
      line: 1,
      reason: 'must begin with the "use client" directive',
    })
  }

  // Pass 1: collect any local aliases bound to the `error` prop (e.g. `({ error: e })`, `const err = error`).
  const errorAliases = new Set<string>(["error"])
  const collectAliases = (node: ts.Node) => {
    if (ts.isBindingElement(node) && getBindingPropertyName(node) === "error" && ts.isIdentifier(node.name)) {
      errorAliases.add(node.name.text)
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (isErrorExpression(node.initializer, errorAliases)) {
        errorAliases.add(node.name.text)
      }
    }
    ts.forEachChild(node, collectAliases)
  }
  collectAliases(sf)

  const visit = (node: ts.Node) => {
    // 1. Property access on error or alias: error.message, (error as Error).stack, props.error.message, e.toString()
    if (ts.isPropertyAccessExpression(node)) {
      const propName = node.name.text
      if (
        (propName === "message" || propName === "stack" || propName === "toString") &&
        isErrorExpression(node.expression, errorAliases)
      ) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        violations.push({
          file: fileLabel,
          line: line + 1,
          reason: `must not access error.${propName}`,
        })
      }
    }

    // 2. Bracket access: error["message"] / error["stack"] / e["message"]
    if (ts.isElementAccessExpression(node)) {
      if (
        isErrorExpression(node.expression, errorAliases) &&
        node.argumentExpression &&
        (ts.isStringLiteral(node.argumentExpression) || ts.isNoSubstitutionTemplateLiteral(node.argumentExpression))
      ) {
        const key = node.argumentExpression.text
        if (key === "message" || key === "stack" || key === "toString") {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          violations.push({
            file: fileLabel,
            line: line + 1,
            reason: `must not access error[${JSON.stringify(key)}]`,
          })
        }
      }
    }

    // 3. String(error) coercion
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "String") {
      for (const arg of node.arguments) {
        if (isErrorExpression(arg, errorAliases)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          violations.push({
            file: fileLabel,
            line: line + 1,
            reason: "must not coerce error via String(error)",
          })
        }
      }
    }

    // 4. Destructuring: const { message, stack } = error (or props.error / alias)
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      if (node.initializer && isErrorExpression(node.initializer, errorAliases)) {
        for (const el of node.name.elements) {
          const propName = getBindingPropertyName(el)
          if (propName === "message" || propName === "stack") {
            const { line } = sf.getLineAndCharacterOfPosition(el.getStart(sf))
            violations.push({
              file: fileLabel,
              line: line + 1,
              reason: `must not destructure ${propName} from error`,
            })
          }
        }
      }
    }

    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.name)) {
      const boundProp = getBindingPropertyName(node)
      if (boundProp === "error") {
        for (const nested of node.name.elements) {
          const propName = getBindingPropertyName(nested)
          if (propName === "message" || propName === "stack") {
            const { line } = sf.getLineAndCharacterOfPosition(nested.getStart(sf))
            violations.push({
              file: fileLabel,
              line: line + 1,
              reason: `must not destructure error.${propName} in parameters`,
            })
          }
        }
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sf)
  return violations
}

type RouteErrorComponent = ComponentType<{
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
}>

const NEW_ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  kind: "public" | "admin"
  Component: RouteErrorComponent
  expectedHeading: string
  expectedBodyFragment: string
  extraLinkHref?: string
}[] = [
  {
    route: "/invites/[token]",
    relPath: "app/invites/[token]/error.tsx",
    kind: "public",
    Component: InviteAcceptErrorPage,
    expectedHeading: "Không tải được lời mời đồng tổ chức",
    expectedBodyFragment: "kiểm tra lại trong mục Chiến dịch của tôi",
  },
  {
    route: "/trai-nghiem/[slug]",
    relPath: "app/trai-nghiem/[slug]/error.tsx",
    kind: "public",
    Component: DemoCampaignSlugErrorPage,
    expectedHeading: "Không tải được chi tiết chiến dịch mẫu",
    expectedBodyFragment: "không phát sinh giao dịch thật",
  },
  {
    route: "/admin/refunds/[id]",
    relPath: "app/admin/refunds/[id]/error.tsx",
    kind: "admin",
    Component: AdminCampaignRefundsErrorPage,
    expectedHeading: "Không tải được hồ sơ ghi khoản hoàn tiền",
    expectedBodyFragment: "không hiển thị số liệu ước lượng",
    extraLinkHref: "/admin/refunds",
  },
  {
    route: "/admin/reports/comments",
    relPath: "app/admin/reports/comments/error.tsx",
    kind: "admin",
    Component: AdminCommentReportsErrorPage,
    expectedHeading: "Không tải được hàng chờ báo cáo bình luận",
    expectedBodyFragment: "không hiển thị số liệu mặc định",
    extraLinkHref: "/admin/reports",
  },
  {
    route: "/admin/reports/wishes",
    relPath: "app/admin/reports/wishes/error.tsx",
    kind: "admin",
    Component: AdminWishReportsErrorPage,
    expectedHeading: "Không tải được hàng chờ báo cáo lời chúc",
    expectedBodyFragment: "không hiển thị số liệu mặc định",
    extraLinkHref: "/admin/reports",
  },
  {
    route: "/admin/statements",
    relPath: "app/admin/statements/error.tsx",
    kind: "admin",
    Component: AdminStatementsErrorPage,
    expectedHeading: "Không tải được bàn đối soát sao kê",
    expectedBodyFragment: "không hiển thị số liệu mặc định",
  },
]

const COVERED_LOADING_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: ComponentType
  expectedLabel: string
  minSkeletonBlocks: number
  expectContainerPage: boolean
}[] = [
  {
    route: "/invites/[token]",
    relPath: "app/invites/[token]/loading.tsx",
    Component: InviteAcceptLoading,
    expectedLabel: "Đang tải lời mời đồng tổ chức...",
    minSkeletonBlocks: 10,
    expectContainerPage: true,
  },
  {
    route: "/admin/refunds/[id]",
    relPath: "app/admin/refunds/[id]/loading.tsx",
    Component: AdminCampaignRefundsLoading,
    expectedLabel: "Đang tải hồ sơ ghi khoản hoàn tiền...",
    minSkeletonBlocks: 12,
    expectContainerPage: false,
  },
  {
    route: "/admin/reports/comments",
    relPath: "app/admin/reports/comments/loading.tsx",
    Component: AdminCommentReportsLoading,
    expectedLabel: "Đang tải hàng chờ báo cáo bình luận...",
    minSkeletonBlocks: 16,
    expectContainerPage: false,
  },
  {
    route: "/admin/reports/wishes",
    relPath: "app/admin/reports/wishes/loading.tsx",
    Component: AdminWishReportsLoading,
    expectedLabel: "Đang tải hàng chờ báo cáo lời chúc...",
    minSkeletonBlocks: 16,
    expectContainerPage: false,
  },
  {
    route: "/admin/statements",
    relPath: "app/admin/statements/loading.tsx",
    Component: AdminStatementsLoading,
    expectedLabel: "Đang tải bàn đối soát sao kê...",
    minSkeletonBlocks: 16,
    expectContainerPage: false,
  },
]

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("Give v100 repo-wide design-token & error-boundary CI guard (DOS/Give#1356)", () => {
  it("enforces 0 raw Tailwind palette utility classes across all non-test apps/web/src/**/*.tsx files", () => {
    const tsxFiles = collectFiles(WEB_SRC_DIR, (name) => name.endsWith(".tsx") && !/\.(?:test|spec)\.tsx$/.test(name))
    expect(tsxFiles.length).toBeGreaterThanOrEqual(200)

    const violations: PaletteViolation[] = []
    for (const filePath of tsxFiles) {
      const relPath = relative(WEB_SRC_DIR, filePath)
      const sourceText = readFileSync(filePath, "utf8")
      violations.push(...scanRawTailwindPalette(sourceText, relPath))
    }

    expect(
      violations.map((v) => `${v.file}:${v.line} — raw Tailwind palette class "${v.match}"`),
      "Use Give semantic tokens (bg-surface, text-fg, border-border, bg-primary-soft, text-danger, etc.) instead of raw Tailwind palette classes"
    ).toEqual([])
  })

  it("detects raw Tailwind palette classes in static strings, modifier prefixes, extended utilities, and template literals while allowing semantic tokens", () => {
    const sample = `
      export function Sample({ active }: { active: boolean }) {
        return (
          <div className="bg-surface text-fg border-border ring-border">
            <span className="bg-red-500 hover:text-slate-600 dark:border-emerald-200 ring-red-500 border-t-rose-400">Bad</span>
            <span className="from-emerald-100 fill-slate-400 divide-gray-200">Extended</span>
            <span className={\`px-2 \${active ? "bg-amber-100" : "bg-primary-soft"} text-sky-700\`}>Template</span>
          </div>
        )
      }
    `
    const hits = scanRawTailwindPalette(sample, "Sample.tsx")
    expect(hits.map((h) => h.match)).toEqual([
      "bg-red-500",
      "text-slate-600",
      "border-emerald-200",
      "ring-red-500",
      "border-t-rose-400",
      "from-emerald-100",
      "fill-slate-400",
      "divide-gray-200",
      "bg-amber-100",
      "text-sky-700",
    ])
  })

  it('enforces that every error.tsx under apps/web/src/app/ starts with "use client" and never leaks error.message or error.stack', () => {
    const errorFiles = collectFiles(WEB_APP_DIR, (name) => basename(name) === "error.tsx")
    expect(errorFiles.length).toBeGreaterThanOrEqual(67)

    const violations: ErrorBoundaryViolation[] = []
    for (const filePath of errorFiles) {
      const relPath = relative(WEB_SRC_DIR, filePath)
      const sourceText = readFileSync(filePath, "utf8")
      violations.push(...scanErrorBoundaryHygiene(sourceText, relPath))
    }

    expect(
      violations.map((v) => `${v.file}:${v.line} — ${v.reason}`),
      'Every error.tsx must start with "use client" and never reference error.message or error.stack'
    ).toEqual([])
  })

  it('detects missing "use client" directive and error leaks via direct, aliased, wrapped, props.error, String(), or toString() access', () => {
    const leakyBoundary = `
      export default function LeakyError(props: { error: Error }, { error: err, error: { stack } }: { error: Error }) {
        const { message } = err
        return (
          <div>
            <p>{props.error.message}</p>
            <pre>{(err as Error).stack}</pre>
            <p>{err["message"]}</p>
            <p>{String(err)}</p>
            <p>{err.toString()}</p>
            <span>{message}{stack}</span>
          </div>
        )
      }
    `
    const hits = scanErrorBoundaryHygiene(leakyBoundary, "LeakyError.tsx")
    expect(hits.map((h) => h.reason)).toEqual([
      'must begin with the "use client" directive',
      "must not destructure error.stack in parameters",
      "must not destructure message from error",
      "must not access error.message",
      "must not access error.stack",
      'must not access error["message"]',
      "must not coerce error via String(error)",
      "must not access error.toString",
    ])
  })
})

describe("Give v100A final 6 routes fail-closed error.tsx boundaries (DOS/Give#1356)", () => {
  it("covers all 6 target routes", () => {
    expect(NEW_ERROR_BOUNDARIES).toHaveLength(6)
  })

  it.each(NEW_ERROR_BOUNDARIES)(
    "renders $route error.tsx fail-closed, PII-free, with retry()/reset() wiring and Vietnamese escape links",
    ({ relPath, kind, Component, expectedHeading, expectedBodyFragment, extraLinkHref }) => {
      const source = readFileSync(resolve(WEB_SRC_DIR, relPath), "utf8")
      expect(source).toMatch(/^\s*["']use client["']/)
      expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

      const leakedError = Object.assign(
        new Error("SENSITIVE_PII_LEAK_0912345678 donor@example.com CCCD 001204009999 Supabase Postgres 500"),
        {
          digest: "DIGEST_INTERNAL_SECRET_1356",
          stack: "Error: SENSITIVE_STACK_TRACE\n    at secretHandler (/srv/app/internal.ts:42:11)",
        }
      )

      const retry = vi.fn()
      const reset = vi.fn()
      act(() => {
        root.render(createElement(Component, { error: leakedError, retry, reset }))
      })

      expect(container.querySelector("h1")?.textContent).toBe(expectedHeading)

      const alert = container.querySelector('[role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain(expectedBodyFragment)

      if (kind === "public") {
        const campaignsLink = container.querySelector<HTMLAnchorElement>('a[href="/chien-dich"]')
        expect(campaignsLink).not.toBeNull()
        expect(campaignsLink?.textContent).toBe("Khám phá chiến dịch")
        expect(campaignsLink?.className).toContain("btn-secondary")

        const homeLink = container.querySelector<HTMLAnchorElement>('a[href="/"]')
        expect(homeLink).not.toBeNull()
        expect(homeLink?.textContent).toBe("Về trang chủ")
        expect(homeLink?.className).toContain("min-h-11")
        expect(container.innerHTML).toContain("container-page")
      } else {
        const adminLink = container.querySelector<HTMLAnchorElement>('a[href="/admin"]')
        expect(adminLink).not.toBeNull()
        expect(adminLink?.textContent).toBe("Về trang quản trị")
        expect(adminLink?.className).toContain("btn-secondary")
        expect(container.innerHTML).not.toContain("container-page")

        if (extraLinkHref) {
          const parentLink = container.querySelector<HTMLAnchorElement>(`a[href="${extraLinkHref}"]`)
          expect(parentLink).not.toBeNull()
          expect(parentLink?.className).toContain("min-h-11")
        }
      }

      const retryButton = container.querySelector<HTMLButtonElement>('button[type="button"]')
      expect(retryButton).not.toBeNull()
      expect(retryButton?.textContent).toBe("Thử tải lại")
      expect(retryButton?.className).toContain("btn-primary")
      expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

      act(() => {
        retryButton?.click()
      })
      expect(retry).toHaveBeenCalledTimes(1)
      expect(reset).not.toHaveBeenCalled()

      // Fallback when only reset() is provided
      const resetOnly = vi.fn()
      act(() => {
        root.render(createElement(Component, { error: leakedError, reset: resetOnly }))
      })
      act(() => {
        container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
      })
      expect(resetOnly).toHaveBeenCalledTimes(1)

      const renderedText = container.textContent ?? ""
      expect(renderedText).not.toMatch(VENDOR_OR_TECH_JARGON)
      expect(renderedText).not.toContain("SENSITIVE_PII_LEAK")
      expect(renderedText).not.toContain("0912345678")
      expect(renderedText).not.toContain("donor@example.com")
      expect(renderedText).not.toContain("SENSITIVE_STACK_TRACE")
      expect(renderedText).not.toContain("secretHandler")
      expect(renderedText).not.toContain("DIGEST_INTERNAL_SECRET_1356")
      expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    }
  )
})

/**
 * Dynamic public routes whose `loading.tsx` files were intentionally removed
 * (alongside root `app/loading.tsx` and the 3 parent-segment `loading.tsx`
 * files `chien-dich`, `trai-nghiem`, and `huong-dan`) so Next.js does not flush
 * a streaming `HTTP 200` `<Suspense>` shell before `notFound()` runs
 * (DOS/Give#1547). All other routes retain enforced `loading.tsx` boundaries.
 */
const DYNAMIC_PUBLIC_404_EXEMPT_LOADING_ROUTES = [
  "app/chien-dich/[slug]/loading.tsx",
  "app/chien-dich/[slug]/ap-phich/loading.tsx",
  "app/chien-dich/[slug]/bao-cao/loading.tsx",
  "app/chien-dich/[slug]/cap-nhat/loading.tsx",
  "app/chien-dich/[slug]/doi-ung/loading.tsx",
  "app/chien-dich/[slug]/dong-hanh/loading.tsx",
  "app/chien-dich/[slug]/sao-ke/loading.tsx",
  "app/danh-muc/[slug]/loading.tsx",
  "app/u/[handle]/loading.tsx",
  "app/u/[handle]/report/loading.tsx",
  "app/trai-nghiem/[slug]/loading.tsx",
  "app/huong-dan/[slug]/loading.tsx",
] as const

const PARENT_404_EXEMPT_LOADING_ROUTES = [
  "app/loading.tsx",
  "app/chien-dich/loading.tsx",
  "app/trai-nghiem/loading.tsx",
  "app/huong-dan/loading.tsx",
] as const

describe("Give v100A remaining 5 non-404 routes Server Component loading.tsx shimmer skeletons (DOS/Give#1356, #1547)", () => {
  it("covers all 5 remaining non-404 routes and keeps the 12 404-capable dynamic public + 4 ancestor loading.tsx files absent", () => {
    expect(COVERED_LOADING_BOUNDARIES).toHaveLength(5)
    expect(DYNAMIC_PUBLIC_404_EXEMPT_LOADING_ROUTES).toHaveLength(12)
    for (const relPath of [...DYNAMIC_PUBLIC_404_EXEMPT_LOADING_ROUTES, ...PARENT_404_EXEMPT_LOADING_ROUTES]) {
      expect(existsSync(resolve(WEB_SRC_DIR, relPath)), `must remain removed for true HTTP 404: ${relPath}`).toBe(false)
    }
  })

  it.each(COVERED_LOADING_BOUNDARIES)(
    "renders $route loading.tsx as a pure Server Component with aria-busy, Vietnamese label, semantic shimmer, and zero nested card borders",
    ({ relPath, Component, expectedLabel, minSkeletonBlocks, expectContainerPage }) => {
      const source = readFileSync(resolve(WEB_SRC_DIR, relPath), "utf8")
      expect(source).not.toMatch(/["']use client["']/)

      const html = renderToStaticMarkup(createElement(Component))
      const wrapper = document.createElement("div")
      wrapper.innerHTML = html

      const rootEl = wrapper.firstElementChild as HTMLElement | null
      expect(rootEl).not.toBeNull()
      expect(rootEl?.getAttribute("role")).toBe("status")
      expect(rootEl?.getAttribute("aria-busy")).toBe("true")
      expect(rootEl?.getAttribute("aria-live")).toBe("polite")
      expect(rootEl?.getAttribute("aria-label")).toBe(expectedLabel)
      expect(rootEl?.querySelector(".sr-only")?.textContent).toBe(expectedLabel)

      const blocks = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
      expect(blocks.length).toBeGreaterThanOrEqual(minSkeletonBlocks)
      for (const block of blocks) {
        expect(block.getAttribute("aria-hidden")).toBe("true")
        expect(block.className).toContain("animate-shimmer")
        expect(block.className).toContain("bg-surface")
        expect(block.className).toContain("motion-reduce:animate-none")
        expect(block.className).toContain("print:animate-none")
        expect(block.className).not.toContain("animate-pulse")
      }

      if (expectContainerPage) {
        expect(html).toContain("container-page")
      } else {
        expect(html).not.toContain("container-page")
      }

      expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
      expect(html).not.toContain("rounded-full")
      expect(wrapper.querySelectorAll(".card .card")).toHaveLength(0)
      expect(wrapper.querySelectorAll(".card .border")).toHaveLength(0)
      expect(wrapper.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)
    }
  )
})
