import { useQuery } from "@tanstack/react-query"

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
}

export type UsageHistory = {
  history: UsageDay[]
  today: UsageToday
}

async function fetchUsageHistory(): Promise<UsageHistory> {
  const res = await fetch("/api/usage/history")
  if (!res.ok) throw new Error("Failed to fetch usage history")
  return res.json()
}

export function useUsageHistory() {
  return useQuery({
    queryKey: ["usage-history"],
    queryFn: fetchUsageHistory,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
