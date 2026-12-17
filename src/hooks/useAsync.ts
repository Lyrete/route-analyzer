import { type DependencyList, useEffect, useMemo, useState } from 'react'
import { errorMessage } from '@/lib/utils'

export type AsyncState<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; message: string }

const LOADING = { status: 'loading' } as const

/** Runs `run` when `deps` change; results that arrive after a change or unmount are dropped. */
export function useAsync<T>(run: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  // A new token per run: a result for an older token means the run is still loading.
  // oxlint-disable-next-line react/use-memo, react-hooks/exhaustive-deps -- the caller lists the deps
  const token = useMemo(() => ({}), deps)
  const [result, setResult] = useState<{ token: object; state: AsyncState<T> } | null>(null)
  useEffect(() => {
    let cancelled = false
    run().then(
      (value) => !cancelled && setResult({ token, state: { status: 'ready', value } }),
      (e: unknown) => !cancelled && setResult({ token, state: { status: 'error', message: errorMessage(e) } }),
    )
    return () => {
      cancelled = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `run` belongs to the same render as `token`
  }, [token])
  return result?.token === token ? result.state : LOADING
}
