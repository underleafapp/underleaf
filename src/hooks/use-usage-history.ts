import { useQuery } from "@tanstack/react-query"
import { apiClient, ApiError } from "@/lib/api-client"
import { useAuthStore } from "@/lib/auth-store"

export type UsageDay = {
  date: string
  total: number
  free: number
  user: number
}

export type UsageToday = {
  totalUsed: number
  totalLimit: number
  totalRemaining: number
  freeUsed: number
  freeLimit: number
  freeRemaining: number
  userUsed: number
  userLimit: number
  userRemaining: number
  userDailyUsed?: number
  userDailyLimit?: number
  userDailyRemaining?: number
  userWeeklyUsed?: number
  userWeeklyLimit?: number
  userWeeklyRemaining?: number
  period?: "day" | "week"
  periodKey?: string
}

export type UsageHistory = {
  history: UsageDay[]
  today: UsageToday
}

export class UsageError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = "UsageError"
    this.status = status
  }
}

async function fetchUsageHistory(): Promise<UsageHistory> {
  let data: UsageHistory
  try {
    data = await apiClient.usage.history()
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "MALFORMED_RESPONSE") throw new UsageError("Invalid response format", 0)
      if (error.status === 401) throw new UsageError("Authentication required", 401)
      if (error.status === 429) throw new UsageError("Rate limited", 429)
      throw new UsageError(`Server error (${error.status})`, error.status)
    }
    throw error
  }
  if (!data || !Array.isArray(data.history) || !data.today) {
    throw new UsageError("Invalid response format", 0)
  }
  return data
}

export function useUsageHistory() {
  const userId = useAuthStore((state) => state.user?.id)
  return useQuery({
    // Usage is private. Keeping it under one shared key can briefly show the
    // prior account's token history while auth is changing.
    queryKey: ["usage-history", userId ?? "anonymous"],
    queryFn: fetchUsageHistory,
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
