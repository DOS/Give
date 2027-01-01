import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it, vi } from "vitest"

import { dispatchCampaignAlertContinuation, type CampaignAlertContinuationPayload } from "./campaign-alerts"

const BASE_PAYLOAD: CampaignAlertContinuationPayload = {
  campaignId: "11111111-1111-4111-8111-111111111111",
  kind: "campaign_update",
  eventKey: "undici-v8-loopback",
  startAfterId: null,
  hop: 1,
}

const activeServers = new Set<Server>()

async function startServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void
): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      handler(req, res, Buffer.concat(chunks).toString("utf8"))
    })
  })
  activeServers.add(server)
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address() as AddressInfo
  return `http://127.0.0.1:${address.port}`
}

async function closeServer(server: Server): Promise<void> {
  activeServers.delete(server)
  server.closeAllConnections?.()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

async function reserveClosedOrigin(): Promise<string> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address() as AddressInfo
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return `http://127.0.0.1:${address.port}`
}

describe("undici v8 unmocked loopback HTTP compatibility (#1722)", () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(Array.from(activeServers, (server) => closeServer(server)))
  })

  it("dispatches a real POST via undici v8 fetch and HTTP/1.1 Agent without Dispatcher mismatch", async () => {
    const seen: Array<{ method?: string; url?: string; auth?: string; contentType?: string; body: string }> = []
    const origin = await startServer((req, res, body) => {
      seen.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        contentType: req.headers["content-type"],
        body,
      })
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true }))
    })

    const ok = await dispatchCampaignAlertContinuation(BASE_PAYLOAD, {
      env: { CRON_SECRET: "test-cron-secret", NEXT_PUBLIC_SITE_URL: origin },
      maxAttempts: 1,
      retryDelayMs: 0,
    })

    expect(ok).toBe(true)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      method: "POST",
      url: "/api/cron/campaign-alerts",
      auth: "Bearer test-cron-secret",
      contentType: "application/json",
    })
    expect(JSON.parse(seen[0]!.body)).toEqual(BASE_PAYLOAD)
  })

  it("retries pre-handler 503 responses and reads JSON handoff bodies cleanly on undici v8", async () => {
    let attempts = 0
    const origin = await startServer((_req, res) => {
      attempts += 1
      if (attempts === 1) {
        res.writeHead(503, { "Content-Type": "text/plain" })
        res.end("overloaded")
        return
      }
      res.writeHead(500, { "Content-Type": "application/json", "X-Give-Continuation-Handled": "1" })
      res.end(JSON.stringify({ continuationScheduled: true }))
    })

    const ok = await dispatchCampaignAlertContinuation(BASE_PAYLOAD, {
      env: { CRON_SECRET: "test-cron-secret", NEXT_PUBLIC_SITE_URL: origin },
      maxAttempts: 3,
      retryDelayMs: 0,
    })

    expect(ok).toBe(true)
    expect(attempts).toBe(2)
  })

  it("classifies real loopback ECONNREFUSED as a retryable pre-delivery connect error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const closedOrigin = await reserveClosedOrigin()

    const ok = await dispatchCampaignAlertContinuation(BASE_PAYLOAD, {
      env: { CRON_SECRET: "test-cron-secret", NEXT_PUBLIC_SITE_URL: closedOrigin },
      maxAttempts: 2,
      retryDelayMs: 0,
    })

    expect(ok).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledWith(
      "campaign_alerts.continuation_dispatch_failed",
      expect.objectContaining({
        campaignId: BASE_PAYLOAD.campaignId,
        kind: BASE_PAYLOAD.kind,
        hop: BASE_PAYLOAD.hop,
        code: "ECONNREFUSED",
        retryable: true,
        attempts: 2,
      })
    )
  })
})
