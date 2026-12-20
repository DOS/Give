"use client"

import { MeError } from "../_components/MeError"

export default function ErrorPage({ error: _error, retry }: { error: unknown; retry: () => void }) {
  return <MeError retry={retry} />
}
