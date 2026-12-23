import { queryOptions } from '@tanstack/react-query'

export type Ready = {
  status: 'UP' | 'DOWN' | 'UNCONFIGURED'
  assistant: 'AVAILABLE' | 'UNAVAILABLE'
}

export async function readProbe(signal: AbortSignal): Promise<Ready> {
  const response = await fetch('/internal/health/ready', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  })
  const body: unknown = await response.json()
  if (body && typeof body === 'object' && 'status' in body && 'assistant' in body &&
      (body.assistant === 'AVAILABLE' || body.assistant === 'UNAVAILABLE') &&
      ((response.status === 200 && body.status === 'UP') ||
       (response.status === 503 && (body.status === 'DOWN' || body.status === 'UNCONFIGURED')))) {
    return { status: body.status, assistant: body.assistant }
  }
  throw new Error('无法确认服务状态')
}

export const readiness = queryOptions({
  queryKey: ['internal', 'health', 'ready'],
  queryFn: ({ signal }) => readProbe(signal),
  retry: false,
  refetchOnReconnect: 'always',
  refetchInterval: 30_000,
  staleTime: 5_000,
})
