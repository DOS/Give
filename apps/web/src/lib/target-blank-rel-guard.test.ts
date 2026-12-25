import { readdirSync, readFileSync } from "node:fs"
import { relative, resolve } from "node:path"

import ts from "typescript"
import { describe, expect, it } from "vitest"

const WEB_SRC_DIR = resolve(__dirname, "..")

interface BlankLinkViolation {
  file: string
  line: number
  tagName: string
  reason: string
}

interface ScanResult {
  checkedElements: number
  violations: BlankLinkViolation[]
}

function collectTsxFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(fullPath))
      continue
    }
    if (!entry.name.endsWith(".tsx")) continue
    if (/\.(?:test|spec)\.tsx$/.test(entry.name)) continue
    results.push(fullPath)
  }
  return results.sort()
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

function isBlankString(value: string): boolean {
  return value.trim().toLowerCase() === "_blank"
}

function expressionCanBeBlank(expr: ts.Expression): boolean {
  const unwrapped = unwrapExpression(expr)
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return isBlankString(unwrapped.text)
  }
  if (ts.isConditionalExpression(unwrapped)) {
    return expressionCanBeBlank(unwrapped.whenTrue) || expressionCanBeBlank(unwrapped.whenFalse)
  }
  if (ts.isBinaryExpression(unwrapped)) {
    const op = unwrapped.operatorToken.kind
    if (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken
    ) {
      return expressionCanBeBlank(unwrapped.left) || expressionCanBeBlank(unwrapped.right)
    }
  }
  return false
}

function targetAttributeCanBeBlank(attr: ts.JsxAttribute): boolean {
  if (!attr.initializer) return false
  if (ts.isStringLiteral(attr.initializer)) {
    return isBlankString(attr.initializer.text)
  }
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    return expressionCanBeBlank(attr.initializer.expression)
  }
  return false
}

function hasBothRelTokens(rawRel: string): boolean {
  const tokens = new Set(rawRel.toLowerCase().split(/\s+/).filter(Boolean))
  return tokens.has("noopener") && tokens.has("noreferrer")
}

function relExpressionGuaranteesSafeTokens(expr: ts.Expression): boolean {
  const unwrapped = unwrapExpression(expr)
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return hasBothRelTokens(unwrapped.text)
  }
  if (ts.isTemplateExpression(unwrapped)) {
    // Join static segments with a non-whitespace sentinel so dynamic interpolations
    // cannot synthesize whitespace boundaries (e.g. `noopener${x}noreferrer` fails).
    const staticParts = [unwrapped.head.text, ...unwrapped.templateSpans.map((span) => span.literal.text)]
    return hasBothRelTokens(staticParts.join("__DYNAMIC__"))
  }
  if (ts.isConditionalExpression(unwrapped)) {
    return (
      relExpressionGuaranteesSafeTokens(unwrapped.whenTrue) && relExpressionGuaranteesSafeTokens(unwrapped.whenFalse)
    )
  }
  return false
}

function inspectRelAttribute(relAttr: ts.JsxAttribute | undefined): string | null {
  if (!relAttr || !relAttr.initializer) {
    return 'missing rel="noopener noreferrer"'
  }
  if (ts.isStringLiteral(relAttr.initializer)) {
    if (hasBothRelTokens(relAttr.initializer.text)) return null
    return `rel=${JSON.stringify(relAttr.initializer.text)} must include both "noopener" and "noreferrer"`
  }
  if (ts.isJsxExpression(relAttr.initializer) && relAttr.initializer.expression) {
    if (relExpressionGuaranteesSafeTokens(relAttr.initializer.expression)) return null
    return 'dynamic rel expression does not statically guarantee both "noopener" and "noreferrer"'
  }
  return 'missing rel="noopener noreferrer"'
}

function scanTsxSource(sourceText: string, fileLabel: string): ScanResult {
  const sf = ts.createSourceFile(fileLabel, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let checkedElements = 0
  const violations: BlankLinkViolation[] = []

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      let targetAttr: ts.JsxAttribute | undefined
      let relAttr: ts.JsxAttribute | undefined

      for (const prop of node.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !ts.isIdentifier(prop.name)) continue
        if (prop.name.text === "target") targetAttr = prop
        if (prop.name.text === "rel") relAttr = prop
      }

      if (targetAttr && targetAttributeCanBeBlank(targetAttr)) {
        checkedElements += 1
        const reason = inspectRelAttribute(relAttr)
        if (reason) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          violations.push({
            file: fileLabel,
            line: line + 1,
            tagName: node.tagName.getText(sf),
            reason,
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return { checkedElements, violations }
}

describe('target="_blank" rel="noopener noreferrer" repo-wide guard (DOS/Give#1345)', () => {
  it('enforces rel containing both "noopener" and "noreferrer" on every target="_blank" JSX element in apps/web/src/**/*.tsx', () => {
    const files = collectTsxFiles(WEB_SRC_DIR)
    expect(files.length).toBeGreaterThan(0)

    let totalChecked = 0
    const allViolations: BlankLinkViolation[] = []

    for (const filePath of files) {
      const relPath = relative(WEB_SRC_DIR, filePath)
      const sourceText = readFileSync(filePath, "utf8")
      const result = scanTsxSource(sourceText, relPath)
      totalChecked += result.checkedElements
      allViolations.push(...result.violations)
    }

    expect(totalChecked).toBeGreaterThanOrEqual(30)
    expect(
      allViolations.map((v) => `${v.file}:${v.line} <${v.tagName}> — ${v.reason}`),
      'Every JSX element with target="_blank" must include rel with both "noopener" and "noreferrer"'
    ).toEqual([])
  })

  it('detects missing or incomplete rel values on static, expression, and conditional target="_blank" elements', () => {
    const sample = `
      export function Sample({ external, extra, prefix }: { external: boolean; extra: string; prefix: string }) {
        return (
          <div>
            <a href="https://give.vn" target="_blank">Missing rel</a>
            <a href="https://give.vn" target="_blank" rel="noreferrer">Missing noopener</a>
            <Link href="/chien-dich/a" target="_blank" rel="noopener">Missing noreferrer</Link>
            <ButtonLink href="/chien-dich/b" target={"_blank"}>Expression target</ButtonLink>
            <a href="https://give.vn" target={external ? "_blank" : undefined}>Conditional target</a>
            <a href="https://give.vn" target="_BLANK">Uppercase target</a>
            <a href="https://give.vn" target="_blank" rel={\`noopener\${extra}noreferrer\`}>Missing space around interpolation</a>
            <a href="https://give.vn" target="_blank" rel={\`\${prefix}noopener noreferrer\`}>Missing space after prefix</a>
            <a href="https://give.vn" target="_blank" rel="noopener noreferrer">Safe static</a>
            <a href="https://give.vn" target="_blank" rel="nofollow ugc noopener noreferrer">Safe with extra tokens</a>
            <a href="https://give.vn" target="_blank" rel={"noopener noreferrer"}>Safe expression</a>
            <a href="https://give.vn" target="_blank" rel={\`\${extra} noopener noreferrer\`}>Safe template</a>
            <a href="https://give.vn" target="_self">Non-blank target</a>
          </div>
        )
      }
    `

    const result = scanTsxSource(sample, "Sample.tsx")
    expect(result.checkedElements).toBe(12)
    expect(result.violations).toHaveLength(8)
    expect(result.violations.map((v) => v.tagName)).toEqual(["a", "a", "Link", "ButtonLink", "a", "a", "a", "a"])
  })
})
