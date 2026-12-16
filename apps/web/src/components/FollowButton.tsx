"use client"

import clsx from "clsx"
import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition, type FormEvent } from "react"

import { buttonClass } from "@/components/ui/Button"
import { BellIcon, CheckIcon } from "@/components/ui/icons"

export interface FollowActionState {
  following: boolean
  count: number
  error?: string
}

const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")
const FOLLOW_NETWORK_ERROR = "Không thể cập nhật theo dõi lúc này. Vui lòng thử lại."

function computeOptimisticFollowCount(baseFollowing: boolean, baseCount: number, nextFollowing: boolean): number {
  const safeBase = Math.max(0, baseCount)
  if (nextFollowing === baseFollowing) return safeBase
  return Math.max(0, safeBase + (nextFollowing ? 1 : -1))
}

function SignedInFollowForm({
  initialFollowing,
  initialCount,
  action,
  followLabel,
  followingLabel,
  countNoun,
  primary,
  full,
  size,
  className,
}: {
  initialFollowing: boolean
  initialCount: number
  action: (state: FollowActionState, formData: FormData) => Promise<FollowActionState>
  followLabel: string
  followingLabel: string
  countNoun: string
  primary: boolean
  full: boolean
  size: "md" | "lg"
  className?: string
}) {
  const safeInitialCount = Math.max(0, initialCount)
  const initialState: FollowActionState = {
    following: initialFollowing,
    count: safeInitialCount,
  }

  // Progressive-enhancement fallback when submitted before client hydration.
  const [, ssrFormAction] = useActionState(action, initialState)
  const [committed, setCommitted] = useState<FollowActionState>(initialState)
  const [, startTransition] = useTransition()
  const [optimistic, setOptimistic] = useOptimistic(committed, (_current, next: FollowActionState) => next)

  const mountedRef = useRef(true)
  const prevPropsRef = useRef({ following: initialFollowing, count: safeInitialCount })
  const serverRef = useRef<FollowActionState>(initialState)
  const desiredRef = useRef<boolean>(initialFollowing)
  const clickVersionRef = useRef(0)
  const inFlightRef = useRef<Promise<FollowActionState> | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const prevProps = prevPropsRef.current
    const propsChanged = prevProps.following !== initialFollowing || prevProps.count !== safeInitialCount
    prevPropsRef.current = { following: initialFollowing, count: safeInitialCount }

    if (!propsChanged || inFlightRef.current !== null) return
    if (
      !serverRef.current.error &&
      serverRef.current.following === initialFollowing &&
      serverRef.current.count === safeInitialCount
    ) {
      return
    }

    const nextServer: FollowActionState = {
      following: initialFollowing,
      count: safeInitialCount,
    }
    serverRef.current = nextServer
    desiredRef.current = initialFollowing
    startTransition(() => {
      if (!mountedRef.current || inFlightRef.current !== null) return
      setCommitted(nextServer)
    })
  }, [initialFollowing, safeInitialCount, startTransition])

  function drainQueue(): Promise<FollowActionState> {
    if (inFlightRef.current) return inFlightRef.current

    const promise = (async (): Promise<FollowActionState> => {
      let currentServer = serverRef.current

      while (true) {
        if (!mountedRef.current) {
          return currentServer
        }

        const versionAtSend = clickVersionRef.current
        const targetFollowing = desiredRef.current
        if (currentServer.following === targetFollowing) {
          desiredRef.current = currentServer.following
          return currentServer
        }

        const formData = new FormData()
        formData.set("intent", targetFollowing ? "follow" : "unfollow")
        let result: FollowActionState

        try {
          result = await action({ following: currentServer.following, count: currentServer.count }, formData)
        } catch {
          const rolledBack: FollowActionState = {
            following: currentServer.following,
            count: currentServer.count,
            error: FOLLOW_NETWORK_ERROR,
          }
          serverRef.current = rolledBack
          desiredRef.current = rolledBack.following
          return rolledBack
        }

        const sanitizedResult: FollowActionState = {
          following: result.following,
          count: Math.max(0, result.count),
          ...(result.error ? { error: result.error } : {}),
        }
        currentServer = sanitizedResult
        serverRef.current = sanitizedResult

        if (!mountedRef.current || sanitizedResult.error) {
          desiredRef.current = sanitizedResult.following
          return sanitizedResult
        }

        const clickedWhileInFlight = clickVersionRef.current !== versionAtSend
        if (clickedWhileInFlight && desiredRef.current !== sanitizedResult.following) {
          continue
        }

        desiredRef.current = sanitizedResult.following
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
    const nextFollowing = !desiredRef.current
    desiredRef.current = nextFollowing
    clickVersionRef.current += 1
    const baseServer = serverRef.current
    const nextCount = computeOptimisticFollowCount(baseServer.following, baseServer.count, nextFollowing)

    startTransition(async () => {
      setOptimistic({ following: nextFollowing, count: nextCount })
      const finalState = await drainQueue()
      if (!mountedRef.current || inFlightRef.current !== null) return
      setCommitted(finalState)
    })
  }

  const following = optimistic.following
  const count = Math.max(0, optimistic.count)
  const countText = `${COUNT_FORMAT.format(count)} ${countNoun}`

  return (
    <div className={clsx("flex flex-col gap-1.5", full ? "w-full" : "items-start", className)}>
      <form action={ssrFormAction} onSubmit={handleSubmit} className={full ? "w-full" : undefined}>
        <input type="hidden" name="intent" value={following ? "unfollow" : "follow"} />
        <button
          type="submit"
          aria-pressed={following}
          className={buttonClass({
            variant: following ? "secondary" : primary ? "primary" : "secondary",
            size,
            full,
            className: clsx(
              "transition-[color,background-color,border-color,transform] duration-150",
              "motion-safe:active:scale-95",
              "motion-reduce:transition-none"
            ),
          })}
        >
          <span
            aria-hidden="true"
            className={clsx(
              "inline-flex shrink-0",
              "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-spring-subtle",
              "motion-reduce:transition-none",
              following ? "motion-safe:scale-110" : "scale-100"
            )}
          >
            {following ? <CheckIcon width={18} height={18} /> : <BellIcon width={18} height={18} />}
          </span>
          {following ? followingLabel : followLabel}
        </button>
      </form>
      {count > 0 && <p className={clsx("text-sm text-muted tabular-nums", full && "text-center")}>{countText}</p>}
      {optimistic.error && (
        <p role="alert" className={clsx("text-sm text-danger", full && "text-center")}>
          {optimistic.error}
        </p>
      )}
    </div>
  )
}

/**
 * Reusable Follow / Unfollow control for public campaign pages (including
 * pre-launch "Nhận thông báo khi mở" CTAs) and public organizer profile pages
 * (`/u/[handle]`, DOS/Give#315, upgraded to `<16ms` React 19 `useOptimistic`
 * in DOS/Give#754).
 *
 * - Guests see a clean login link carrying `return_path` (using a plain `<a>`
 *   so Next.js never prefetches the OAuth redirect).
 * - Signed-in users toggle follow state via React 19 `useOptimistic` inside
 *   `startTransition` with immediate `<16ms` icon/label/count feedback,
 *   serialized rapid-click coalescing, and automatic rollback on error.
 */
export function FollowButton({
  following: initialFollowing,
  count: initialCount,
  signedIn,
  loginHref,
  action,
  followLabel = "Theo dõi",
  followingLabel = "Đang theo dõi",
  countNoun = "người theo dõi",
  primary = false,
  full = false,
  size = "md",
  className,
}: {
  following: boolean
  count: number
  signedIn: boolean
  loginHref: string
  action: (state: FollowActionState, formData: FormData) => Promise<FollowActionState>
  followLabel?: string
  followingLabel?: string
  countNoun?: string
  primary?: boolean
  full?: boolean
  size?: "md" | "lg"
  className?: string
}) {
  if (!signedIn) {
    const countText = `${COUNT_FORMAT.format(Math.max(0, initialCount))} ${countNoun}`
    return (
      <div className={clsx("flex flex-col gap-1.5", full ? "w-full" : "items-start", className)}>
        <a
          href={loginHref}
          className={buttonClass({
            variant: primary ? "primary" : "secondary",
            size,
            full,
            className: clsx(
              "transition-[color,background-color,border-color,transform] duration-150",
              "motion-safe:active:scale-95",
              "motion-reduce:transition-none"
            ),
          })}
        >
          <BellIcon width={18} height={18} />
          {followLabel}
        </a>
        {initialCount > 0 && (
          <p className={clsx("text-sm text-muted tabular-nums", full && "text-center")}>{countText}</p>
        )}
      </div>
    )
  }

  return (
    <SignedInFollowForm
      initialFollowing={initialFollowing}
      initialCount={initialCount}
      action={action}
      followLabel={followLabel}
      followingLabel={followingLabel}
      countNoun={countNoun}
      primary={primary}
      full={full}
      size={size}
      className={className}
    />
  )
}
