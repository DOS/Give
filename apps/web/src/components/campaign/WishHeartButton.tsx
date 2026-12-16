"use client"

import clsx from "clsx"
import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition, type FormEvent } from "react"

import { HeartIcon } from "@/components/ui/icons"

export interface WishHeartActionState {
  hearted: boolean
  heartCount: number
  error?: string
}

const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")
const WISH_HEART_NETWORK_ERROR = "Không thể cập nhật lượt tim lúc này. Vui lòng thử lại."

function computeOptimisticHeartCount(baseHearted: boolean, baseCount: number, nextHearted: boolean): number {
  const safeBase = Math.max(0, baseCount)
  if (nextHearted === baseHearted) return safeBase
  return Math.max(0, safeBase + (nextHearted ? 1 : -1))
}

function SignedInWishHeartForm({
  initialHearted,
  initialHeartCount,
  action,
}: {
  initialHearted: boolean
  initialHeartCount: number
  action: (state: WishHeartActionState, formData: FormData) => Promise<WishHeartActionState>
}) {
  const safeInitialCount = Math.max(0, initialHeartCount)
  const initialState: WishHeartActionState = {
    hearted: initialHearted,
    heartCount: safeInitialCount,
  }

  // Progressive-enhancement fallback when submitted before client hydration.
  const [, ssrFormAction] = useActionState(action, initialState)
  const [committed, setCommitted] = useState<WishHeartActionState>(initialState)
  const [, startTransition] = useTransition()
  const [optimistic, setOptimistic] = useOptimistic(committed, (_current, next: WishHeartActionState) => next)

  const mountedRef = useRef(true)
  const prevPropsRef = useRef({ hearted: initialHearted, heartCount: safeInitialCount })
  const serverRef = useRef<WishHeartActionState>(initialState)
  const desiredRef = useRef<boolean>(initialHearted)
  const clickVersionRef = useRef(0)
  const inFlightRef = useRef<Promise<WishHeartActionState> | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const prevProps = prevPropsRef.current
    const propsChanged = prevProps.hearted !== initialHearted || prevProps.heartCount !== safeInitialCount
    prevPropsRef.current = { hearted: initialHearted, heartCount: safeInitialCount }

    if (!propsChanged || inFlightRef.current !== null) return
    if (
      !serverRef.current.error &&
      serverRef.current.hearted === initialHearted &&
      serverRef.current.heartCount === safeInitialCount
    ) {
      return
    }

    const nextServer: WishHeartActionState = {
      hearted: initialHearted,
      heartCount: safeInitialCount,
    }
    serverRef.current = nextServer
    desiredRef.current = initialHearted
    startTransition(() => {
      if (!mountedRef.current || inFlightRef.current !== null) return
      setCommitted(nextServer)
    })
  }, [initialHearted, safeInitialCount, startTransition])

  function drainQueue(): Promise<WishHeartActionState> {
    if (inFlightRef.current) return inFlightRef.current

    const promise = (async (): Promise<WishHeartActionState> => {
      let currentServer = serverRef.current

      while (true) {
        if (!mountedRef.current) {
          return currentServer
        }

        const versionAtSend = clickVersionRef.current
        const targetHearted = desiredRef.current
        if (currentServer.hearted === targetHearted) {
          desiredRef.current = currentServer.hearted
          return currentServer
        }

        const formData = new FormData()
        formData.set("intent", targetHearted ? "heart" : "unheart")
        let result: WishHeartActionState

        try {
          result = await action({ hearted: currentServer.hearted, heartCount: currentServer.heartCount }, formData)
        } catch {
          const rolledBack: WishHeartActionState = {
            hearted: currentServer.hearted,
            heartCount: currentServer.heartCount,
            error: WISH_HEART_NETWORK_ERROR,
          }
          serverRef.current = rolledBack
          desiredRef.current = rolledBack.hearted
          return rolledBack
        }

        const sanitizedResult: WishHeartActionState = {
          hearted: result.hearted,
          heartCount: Math.max(0, result.heartCount),
          ...(result.error ? { error: result.error } : {}),
        }
        currentServer = sanitizedResult
        serverRef.current = sanitizedResult

        if (!mountedRef.current || sanitizedResult.error) {
          desiredRef.current = sanitizedResult.hearted
          return sanitizedResult
        }

        const clickedWhileInFlight = clickVersionRef.current !== versionAtSend
        if (clickedWhileInFlight && desiredRef.current !== sanitizedResult.hearted) {
          continue
        }

        desiredRef.current = sanitizedResult.hearted
        return sanitizedResult
      }
    })().finally(() => {
      inFlightRef.current = null
    })

    inFlightRef.current = promise
    return promise
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextHearted = !desiredRef.current
    desiredRef.current = nextHearted
    clickVersionRef.current += 1
    const baseServer = serverRef.current
    const nextCount = computeOptimisticHeartCount(baseServer.hearted, baseServer.heartCount, nextHearted)

    startTransition(async () => {
      setOptimistic({ hearted: nextHearted, heartCount: nextCount })
      const finalState = await drainQueue()
      if (!mountedRef.current || inFlightRef.current !== null) return
      setCommitted(finalState)
    })
  }

  const hearted = optimistic.hearted
  const count = Math.max(0, optimistic.heartCount)

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <form action={ssrFormAction} onSubmit={handleSubmit}>
        <input type="hidden" name="intent" value={hearted ? "unheart" : "heart"} />
        <button
          type="submit"
          aria-pressed={hearted}
          aria-label={hearted ? `Bỏ tim lời chúc (${count} tim)` : `Gửi tim cho lời chúc (${count} tim)`}
          className={clsx(
            "hit-area inline-flex min-h-9 items-center gap-2 rounded border px-3 text-sm font-medium",
            "transition-[color,background-color,border-color,transform] duration-150",
            "motion-safe:active:scale-95",
            "motion-reduce:transition-none",
            hearted
              ? "border-primary bg-primary-soft text-primary"
              : "border-border bg-bg text-muted hover:border-primary/40 hover:text-fg"
          )}
        >
          <HeartIcon
            width={18}
            height={18}
            fill={hearted ? "currentColor" : "none"}
            className={clsx(
              "shrink-0",
              "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-spring-subtle",
              "motion-reduce:transition-none",
              hearted ? "motion-safe:scale-110" : "scale-100"
            )}
          />
          <span className="tabular-nums">{COUNT_FORMAT.format(count)}</span>
        </button>
      </form>
      {optimistic.error && (
        <p role="alert" className="text-sm text-danger">
          {optimistic.error}
        </p>
      )}
    </div>
  )
}

/**
 * Interactive heart toggle on the Donor Wishes Wall (DOS/Give#320, upgraded to
 * `<16ms` React 19 `useOptimistic` in DOS/Give#754).
 *
 * - Signed-in users toggle their own heart atomically via
 *   `give.toggle_contribution_heart` under `dbAs(session.accessToken)` with
 *   instantaneous optimistic feedback, serialized double-click coalescing, and
 *   automatic rollback on error or network failure.
 * - Guests see a plain `<a>` link to `/auth/login?return_path=...` so Next.js
 *   never prefetches the OAuth redirect.
 */
export function WishHeartButton({
  hearted: initialHearted,
  heartCount: initialHeartCount,
  signedIn,
  loginHref,
  action,
}: {
  hearted: boolean
  heartCount: number
  signedIn: boolean
  loginHref: string
  action: (state: WishHeartActionState, formData: FormData) => Promise<WishHeartActionState>
}) {
  const count = Math.max(0, initialHeartCount)

  if (!signedIn) {
    return (
      <a
        href={loginHref}
        aria-label={`Đăng nhập để gửi tim cho lời chúc (${count} tim)`}
        className={clsx(
          "hit-area inline-flex min-h-9 items-center gap-2 rounded border border-border bg-bg px-3 text-sm font-medium text-muted hover:border-primary/40 hover:text-fg",
          "transition-[color,background-color,border-color,transform] duration-150",
          "motion-safe:active:scale-95",
          "motion-reduce:transition-none"
        )}
      >
        <HeartIcon width={18} height={18} className="shrink-0" />
        <span className="tabular-nums">{COUNT_FORMAT.format(count)}</span>
      </a>
    )
  }

  return <SignedInWishHeartForm initialHearted={initialHearted} initialHeartCount={count} action={action} />
}
