"use client"

import { MeError } from "../_components/MeError"

/** Next.js 16 route error boundary for `/quan-ly/chien-dich`. */
export default function ErrorPage({ error: _error, retry }: { error: unknown; retry: () => void }) {
  return <MeError retry={retry} />
}
