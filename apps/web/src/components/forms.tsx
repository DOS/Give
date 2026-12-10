"use client"

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ReactNode } from "react"

import { ContactText } from "@/components/ContactText"
import { toast } from "@/components/ui/Toast"
import type { ActionResult } from "@/lib/errors"

type FormAction = (state: ActionResult, formData: FormData) => Promise<ActionResult>

const PendingContext = createContext(false)

/**
 * A form bound to a server action that returns an ActionResult; shows the
 * action's message under the fields.
 *
 * Once hydrated, it submits through startTransition and prevents the default
 * submit: React 19 resets uncontrolled fields after every submission it runs
 * from the `action` prop, which would throw away what the person typed when
 * the server rejects it, and React skips that path when the default was
 * prevented. The `action` prop stays so a submit before hydration still
 * posts to the server action instead of a GET with the fields in the URL.
 * Fields keep their values unless `resetOnSuccess` is set and it succeeded.
 */
export function ActionForm({
  action,
  children,
  className,
  confirm,
  resetOnSuccess,
}: {
  action: FormAction
  children: ReactNode
  className?: string
  /** Asks the person before submitting (for irreversible actions). */
  confirm?: string
  /** Clears the fields after a successful submission (for "add" forms). */
  resetOnSuccess?: boolean
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const formRef = useRef<HTMLFormElement>(null)
  const lastToastedRef = useRef<ActionResult>(null)

  useEffect(() => {
    if (resetOnSuccess && state?.ok) formRef.current?.reset()
  }, [state, resetOnSuccess])

  useEffect(() => {
    if (!state?.message || lastToastedRef.current === state) return
    lastToastedRef.current = state
    toast({
      title: state.message,
      tone: state.ok ? "success" : "danger",
    })
  }, [state])

  return (
    <form
      ref={formRef}
      action={formAction}
      className={className}
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        const confirmMessage = (submitter instanceof HTMLElement ? submitter.dataset.confirm : undefined) || confirm
        if (confirmMessage && !window.confirm(confirmMessage)) return
        const formData = new FormData(event.currentTarget, submitter)
        startTransition(() => formAction(formData))
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {state?.message && (
        <p role={state.ok ? "status" : "alert"} className={`mt-2 text-sm ${state.ok ? "text-primary" : "text-danger"}`}>
          <ContactText text={state.message} />
        </p>
      )}
    </form>
  )
}

export function SubmitButton({
  children,
  className = "btn-primary",
  name,
  value,
  confirm,
  disabled,
}: {
  children: ReactNode
  className?: string
  name?: string
  value?: string
  /** Per-button confirmation prompt when a form has multiple submit intents. */
  confirm?: string
  /** Turns the button off while a precondition shown next to it is unmet. */
  disabled?: boolean
}) {
  const pending = useContext(PendingContext)
  return (
    <button
      type="submit"
      className={className}
      disabled={pending || disabled}
      name={name}
      value={value}
      data-confirm={confirm}
    >
      {pending ? "Đang xử lý…" : children}
    </button>
  )
}
