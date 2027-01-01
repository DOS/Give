import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const ROOT_PACKAGE_JSON = resolve(REPO_ROOT, "package.json")
const WEB_PACKAGE_JSON = resolve(REPO_ROOT, "apps/web/package.json")
const NVMRC_PATH = resolve(REPO_ROOT, ".nvmrc")

type PackageManifest = {
  engines?: { node?: string }
  devDependencies?: Record<string, string>
}

function readManifest(path: string): PackageManifest {
  return JSON.parse(readFileSync(path, "utf8")) as PackageManifest
}

function parseEngineMajor(range: string | undefined, label: string): number {
  expect(range, `${label} must declare engines.node`).toMatch(/^\d+\.x$/)
  return Number.parseInt(range!.split(".")[0]!, 10)
}

function parseNvmrcMajor(raw: string): number {
  const trimmed = raw.trim()
  expect(trimmed, ".nvmrc must contain a Node version").toMatch(/^v?\d+(?:\.\d+){0,2}$/)
  return Number.parseInt(trimmed.replace(/^v/, "").split(".")[0]!, 10)
}

function parseTypesNodeMajor(range: string | undefined): number {
  expect(range, "apps/web/package.json must declare devDependencies.@types/node").toMatch(/^[\^~]?\d+(?:\.\d+){0,2}$/)
  return Number.parseInt(range!.replace(/^[\^~]/, "").split(".")[0]!, 10)
}

describe("Node engine contract (DOS/Give#1772)", () => {
  it("keeps root package.json, apps/web/package.json, .nvmrc, and @types/node on the same Node major", () => {
    const rootManifest = readManifest(ROOT_PACKAGE_JSON)
    const webManifest = readManifest(WEB_PACKAGE_JSON)
    const nvmrc = readFileSync(NVMRC_PATH, "utf8")

    const rootMajor = parseEngineMajor(rootManifest.engines?.node, "package.json")
    const webMajor = parseEngineMajor(webManifest.engines?.node, "apps/web/package.json")
    const nvmrcMajor = parseNvmrcMajor(nvmrc)
    const typesNodeMajor = parseTypesNodeMajor(webManifest.devDependencies?.["@types/node"])

    expect(webManifest.engines?.node).toBe(rootManifest.engines?.node)
    expect(webMajor).toBe(rootMajor)
    expect(nvmrcMajor).toBe(rootMajor)
    expect(typesNodeMajor).toBe(rootMajor)
  })
})
