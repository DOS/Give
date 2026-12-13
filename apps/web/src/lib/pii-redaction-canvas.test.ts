import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildRedactedFilename,
  computeBoxIoU,
  computeScaledDimensions,
  hitTestRedactionBox,
  MAX_REDACTION_BOXES,
  mergeAiHintBoxes,
  normalizedBoxToPixels,
  normalizeDragRect,
  pixelateRgbaBuffer,
  REDACTION_SOLID_FILL_COLOR,
  renderRedactedImageBlob,
  type RedactionBox,
} from "./pii-redaction-canvas"

describe("pii-redaction-canvas (Give v31A Phase 1, DOS/Give#639)", () => {
  it("stays 100% client-safe with zero server/supabase/ai imports", () => {
    const filePath = resolve(dirname(fileURLToPath(import.meta.url)), "pii-redaction-canvas.ts")
    const source = readFileSync(filePath, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "")
    expect(source).not.toMatch(/["']server-only["']/)
    expect(source).not.toMatch(/@\/server\//)
    expect(source).not.toMatch(/supabase/i)
    expect(source).not.toMatch(/from\s+["']ai["']/)
  })

  describe("normalizeDragRect", () => {
    it("normalizes drag coordinates in any direction and clamps to [0, 1]", () => {
      // Bottom-right to top-left drag extending outside canvas
      const box = normalizeDragRect({ x: 1.2, y: 0.8 }, { x: -0.1, y: 0.25 })
      expect(box).not.toBeNull()
      expect(box!.x).toBe(0)
      expect(box!.y).toBe(0.25)
      expect(box!.width).toBe(1)
      expect(box!.height).toBeCloseTo(0.55, 10)
      expect(box!.x + box!.width).toBeLessThanOrEqual(1)
      expect(box!.y + box!.height).toBeLessThanOrEqual(1)
    })

    it("ignores accidental micro-taps below minSize and non-finite points", () => {
      expect(normalizeDragRect({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.505 })).toBeNull()
      expect(normalizeDragRect({ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.503 })).toBeNull()
      expect(normalizeDragRect({ x: Number.NaN, y: 0.2 }, { x: 0.5, y: 0.5 })).toBeNull()
      expect(normalizeDragRect({ x: 0.2, y: 0.2 }, { x: Number.POSITIVE_INFINITY, y: 0.5 })).toBeNull()
    })
  })

  describe("normalizedBoxToPixels", () => {
    it("maps normalized coordinates to conservative integer canvas pixel bounds", () => {
      const rect = normalizedBoxToPixels({ x: 0.1, y: 0.2, width: 0.25, height: 0.5 }, 1000, 800)
      expect(rect).toEqual({ x: 100, y: 160, width: 250, height: 400 })

      // Edge box reaching right/bottom boundary stays strictly within canvas
      const edge = normalizedBoxToPixels({ x: 0.995, y: 0.995, width: 0.005, height: 0.005 }, 100, 100)
      expect(edge.x).toBeGreaterThanOrEqual(0)
      expect(edge.y).toBeGreaterThanOrEqual(0)
      expect(edge.x + edge.width).toBeLessThanOrEqual(100)
      expect(edge.y + edge.height).toBeLessThanOrEqual(100)
      expect(edge.width).toBeGreaterThanOrEqual(1)
      expect(edge.height).toBeGreaterThanOrEqual(1)
    })

    it("returns zero rect for non-positive or non-finite canvas dimensions", () => {
      expect(normalizedBoxToPixels({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, 0, 500)).toEqual({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      })
      expect(normalizedBoxToPixels({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, Number.NaN, 500)).toEqual({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      })
    })
  })

  describe("hitTestRedactionBox", () => {
    const boxes: RedactionBox[] = [
      { id: "bottom", x: 0.1, y: 0.1, width: 0.5, height: 0.5, style: "solid", source: "manual" },
      { id: "top", x: 0.25, y: 0.25, width: 0.4, height: 0.4, style: "pixelate", source: "ai_hint" },
    ]

    it("returns the topmost overlapping box ID in reverse paint order", () => {
      expect(hitTestRedactionBox({ x: 0.3, y: 0.3 }, boxes)).toBe("top")
      expect(hitTestRedactionBox({ x: 0.15, y: 0.15 }, boxes)).toBe("bottom")
      expect(hitTestRedactionBox({ x: 0.9, y: 0.9 }, boxes)).toBeNull()
      expect(hitTestRedactionBox({ x: Number.NaN, y: 0.3 }, boxes)).toBeNull()
    })
  })

  describe("mergeAiHintBoxes", () => {
    it("dedupes >85% IoU overlaps, drops null/tiny hints, and caps at MAX_REDACTION_BOXES (40)", () => {
      const existing: RedactionBox[] = [
        { id: "manual-1", x: 0.1, y: 0.1, width: 0.2, height: 0.1, style: "solid", source: "manual" },
      ]

      const merged = mergeAiHintBoxes(
        existing,
        [
          // Near-identical overlap (> 85% IoU) -> must be deduped
          { id: "pii-1", approxBox: { x: 0.101, y: 0.1, width: 0.199, height: 0.1 } },
          // Distinct box -> added
          { id: "pii-2", approxBox: { x: 0.5, y: 0.5, width: 0.2, height: 0.1 } },
          // Null box -> dropped
          { id: "pii-3", approxBox: null },
          // Tiny < 0.005 box -> dropped
          { id: "pii-4", approxBox: { x: 0.8, y: 0.8, width: 0.002, height: 0.05 } },
        ],
        "pixelate"
      )

      expect(computeBoxIoU(existing[0], { x: 0.101, y: 0.1, width: 0.199, height: 0.1 })).toBeGreaterThan(0.85)
      expect(merged).toHaveLength(2)
      expect(merged[0].id).toBe("manual-1")
      expect(merged[1]).toMatchObject({
        id: "ai-pii-2",
        x: 0.5,
        y: 0.5,
        width: 0.2,
        height: 0.1,
        style: "pixelate",
        source: "ai_hint",
      })

      // Cap enforcement at 40 boxes
      const manyHints = Array.from({ length: 60 }, (_, i) => ({
        id: `hint-${i}`,
        approxBox: {
          x: (i % 10) * 0.1,
          y: Math.floor(i / 10) * 0.15,
          width: 0.08,
          height: 0.1,
        },
      }))
      const capped = mergeAiHintBoxes([], manyHints, "solid")
      expect(capped).toHaveLength(MAX_REDACTION_BOXES)
    })
  })

  describe("buildRedactedFilename & computeScaledDimensions & pixelateRgbaBuffer", () => {
    it("produces safe ASCII slugs with -da-che suffix and requested extension", () => {
      expect(buildRedactedFilename("Hóa đơn viện phí Đợt #1.JPG", "image/webp")).toBe(
        "hoa-don-vien-phi-dot-1-da-che.webp"
      )
      expect(buildRedactedFilename("receipt.png", "image/png")).toBe("receipt-da-che.png")
      expect(buildRedactedFilename("", "image/webp")).toBe("chung-tu-da-che.webp")
      expect(buildRedactedFilename("../../../secret/biên-lai-đã-che.jpg", "image/webp")).toBe("bien-lai-da-che.webp")
      expect(buildRedactedFilename("!!!.png", "image/png")).toBe("chung-tu-da-che.png")
    })

    it("caps longest edge at 2400px without upscaling smaller images", () => {
      expect(computeScaledDimensions(4800, 2400)).toEqual({ width: 2400, height: 1200 })
      expect(computeScaledDimensions(1600, 3200)).toEqual({ width: 1200, height: 2400 })
      expect(computeScaledDimensions(1200, 900)).toEqual({ width: 1200, height: 900 })
    })

    it("deterministically averages RGBA blocks so original high-frequency pixels are erased", () => {
      // 4x2 image pixelated with blockSize = 2 -> two 2x2 blocks
      const data = new Uint8ClampedArray([
        // Row 0: block 0 (0, 100), block 1 (200, 240)
        0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 240, 240, 240, 255,
        // Row 1: block 0 (100, 200), block 1 (220, 220)
        100, 100, 100, 255, 200, 200, 200, 255, 220, 220, 220, 255, 220, 220, 220, 255,
      ])

      pixelateRgbaBuffer(data, 4, 2, 2)

      // Block 0 avg = (0 + 100 + 100 + 200) / 4 = 100
      expect(data[0]).toBe(100)
      expect(data[4]).toBe(100)
      expect(data[16]).toBe(100)
      expect(data[20]).toBe(100)

      // Block 1 avg = (200 + 240 + 220 + 220) / 4 = 220
      expect(data[8]).toBe(220)
      expect(data[12]).toBe(220)
      expect(data[24]).toBe(220)
      expect(data[28]).toBe(220)
    })
  })

  describe("renderRedactedImageBlob", () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it("caps max edge at 2400px, applies solid + pixelate boxes, and exports WebP with PNG fallback", async () => {
      const fillRect = vi.fn()
      const drawImage = vi.fn()
      const putImageData = vi.fn()
      const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4).fill(180),
        width: w,
        height: h,
      }))

      let nextWebpSupported = true
      const fakeCtx = {
        fillStyle: "",
        drawImage,
        fillRect,
        getImageData,
        putImageData,
      }
      const fakeCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => fakeCtx),
        toBlob: vi.fn((cb: (b: Blob | null) => void, mime: string) => {
          if (mime === "image/webp" && !nextWebpSupported) {
            cb(null)
            return
          }
          cb(new Blob([new Uint8Array([1, 2, 3, 4])], { type: mime }))
        }),
      }

      vi.stubGlobal("document", {
        createElement: vi.fn(() => fakeCanvas),
      })

      const mockSource = { width: 4800, height: 2400 } as unknown as HTMLCanvasElement
      const boxes: RedactionBox[] = [
        { id: "solid-1", x: 0.1, y: 0.1, width: 0.2, height: 0.1, style: "solid", source: "manual" },
        { id: "pix-1", x: 0.5, y: 0.5, width: 0.1, height: 0.1, style: "pixelate", source: "ai_hint" },
      ]

      const webpRes = await renderRedactedImageBlob(mockSource, boxes)
      expect(webpRes.mimeType).toBe("image/webp")
      expect(webpRes.width).toBe(2400)
      expect(webpRes.height).toBe(1200)
      expect(webpRes.appliedBoxes).toBe(2)
      expect(fakeCtx.fillStyle).toBe(REDACTION_SOLID_FILL_COLOR)
      expect(fillRect).toHaveBeenCalledWith(240, 120, 480, 120)
      expect(getImageData).toHaveBeenCalledWith(1200, 600, 240, 120)
      expect(putImageData).toHaveBeenCalledTimes(1)

      // PNG fallback when browser canvas returns null for WebP
      nextWebpSupported = false
      const pngRes = await renderRedactedImageBlob(mockSource, boxes)
      expect(pngRes.mimeType).toBe("image/png")
      expect(pngRes.blob.type).toBe("image/png")
    })
  })
})
