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

async function fetchSubscription(): Promise<SubscriptionResponse> {
  const res = await fetch("/api/payments/subscription")
  if (!res.ok) return { subscription: null }
  return res.json()
}

export function useSubscription() {
  return useQuery({
    queryKey: ["subscription"],
    queryFn: fetchSubscription,
    staleTime: 30_000,
  })
}
