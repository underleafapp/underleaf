import { useQuery } from "@tanstack/react-query"

export type SubscriptionInfo = {
  id: string
  dodoSubscriptionId: string
  status: string
  plan: string
  currentPeriodStart: number
  currentPeriodEnd: number
  createdAt: number
}

type SubscriptionResponse = {
  subscription: SubscriptionInfo | null
}

export class SubscriptionError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = "SubscriptionError"
    this.status = status
  }
}

async function fetchSubscription(): Promise<SubscriptionResponse> {
  const res = await fetch("/api/payments/subscription")
  if (!res.ok) {
    if (res.status === 401) throw new SubscriptionError("Authentication required", 401)
    if (res.status === 404) return { subscription: null }
    throw new SubscriptionError(`Server error (${res.status})`, res.status)
  }
  return res.json()
}

export function useSubscription() {
  return useQuery({
    queryKey: ["subscription"],
    queryFn: fetchSubscription,
    staleTime: 30_000,
  })
}
