import { useQuery } from "@tanstack/react-query"
import { apiClient, ApiError } from "@/lib/api-client"
import { useAuthStore } from "@/lib/auth-store"

export type SubscriptionInfo = {
  id: string
  dodoSubscriptionId: string
  productId: string | null
  currency: string | null
  amountMinor: number | null
  status: string
  plan: string
  currentPeriodStart: number
  currentPeriodEnd: number
  paidThrough: number | null
  graceEndsAt: number | null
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
  try {
    return await apiClient.payments.subscription()
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) throw new SubscriptionError("Authentication required", 401)
      if (error.status === 404) return { subscription: null }
      throw new SubscriptionError(`Server error (${error.status})`, error.status)
    }
    throw error
  }
}

export function useSubscription() {
  const userId = useAuthStore((s) => s.user?.id)
  return useQuery({
    queryKey: ["subscription", userId ?? "current"],
    queryFn: fetchSubscription,
    enabled: Boolean(userId),
    staleTime: 30_000,
  })
}
