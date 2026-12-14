import { cn } from "@/lib/utils"

/** A thin progress bar as the system draws one; with no fraction it is indeterminate. */
export function UpdateProgressBar({ fraction, className }: { fraction: number | null; className?: string }) {
  return (
    <div role="progressbar" aria-label="Update download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)} className={cn("relative h-1 overflow-hidden rounded-full bg-fill-pressed", className)}>
      {fraction === null ? (
        <span className="absolute inset-y-0 w-1/3 animate-[update-sweep_1.4s_ease-in-out_infinite] rounded-full bg-brand motion-reduce:animate-none" />
      ) : (
        <span className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-200 ease-out" style={{ width: `${fraction * 100}%` }} />
      )}
    </div>
  )
}

/** A small ring for a toolbar button: how much of the update has arrived. */
export function UpdateProgressRing({ fraction, size = 16 }: { fraction: number | null; size?: number }) {
  const radius = size / 2 - 1.5
  const length = 2 * Math.PI * radius
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className={cn("-rotate-90", fraction === null && "animate-spin motion-reduce:animate-none")}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth="2" className="stroke-fill-pressed" />
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth="2" strokeLinecap="round" className="stroke-brand transition-[stroke-dashoffset] duration-200 ease-out" strokeDasharray={length} strokeDashoffset={length * (1 - (fraction ?? 0.25))} />
    </svg>
  )
}
