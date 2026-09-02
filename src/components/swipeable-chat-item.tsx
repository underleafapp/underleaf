import { type ReactNode } from "react"
import { useDrag } from "@use-gesture/react"
import { animate, motion, useMotionValue } from "motion/react"
import { PencilIcon, TrashIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"

// Apple Design §6: Exponential-decay momentum projection
function project(initialVelocity: number, decelerationRate = 0.998): number {
  return (initialVelocity / 1000) * decelerationRate / (1 - decelerationRate)
}

// Apple Design §9: Progressive rubber-band resistance
function rubberband(overshoot: number, dimension = 120, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

function ActionButton({
  onClick,
  destructive,
  children,
}: {
  onClick: () => void
  destructive?: boolean
  children: ReactNode
}) {
  return (
    <button type="button"
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className={cn(
        "flex items-center justify-center size-9 rounded-lg transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.97]",
        destructive
          ? "bg-red-500/10 text-red-500 hover:bg-red-500/20 active:bg-red-500/30"
          : "bg-muted/80 text-muted-foreground hover:text-foreground hover:bg-muted active:bg-muted/60",
      )}
    >
      {children}
    </button>
  )
}

export function SwipeableChatItem({
  children,
  onRename,
  onDelete,
}: {
  children: ReactNode
  onRename: () => void
  onDelete: () => void
}) {
  const x = useMotionValue(0)

  const bind = useDrag(
    ({ active, offset: [ox], velocity: [vx], direction: [dx] }) => {
      if (active) {
        if (ox > 0) {
          x.set(rubberband(ox, 60))
        } else if (ox < -120) {
          x.set(-120 + rubberband(ox + 120, 60))
        } else {
          x.set(ox)
        }
      } else {
        const velPxPerSec = vx * dx * 1000
        const projected = ox + project(velPxPerSec)
        const target = projected < -60 ? -120 : 0
        const hasMomentum = Math.abs(velPxPerSec) > 200

        if (target === -120) {
          try { navigator.vibrate?.(10) } catch {}
        }

        animate(x, target, {
          type: "spring",
          bounce: hasMomentum ? 0.18 : 0,
          duration: 0.35,
          velocity: velPxPerSec,
        })
      }
    },
    {
      axis: "x",
      from: () => [x.get(), 0],
      threshold: 8,
    },
  )

  const handleAction = (action: () => void) => {
    action()
    animate(x, 0, { type: "spring", bounce: 0, duration: 0.3 })
  }

  return (
    <div className="relative overflow-hidden">
      <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-1 z-0">
        <ActionButton onClick={() => handleAction(onRename)}>
          <PencilIcon className="size-4" />
        </ActionButton>
        <ActionButton onClick={() => handleAction(onDelete)} destructive>
          <TrashIcon className="size-4" />
        </ActionButton>
      </div>
      <div className="relative z-10 touch-pan-y" {...bind()}>
        <motion.div style={{ x }}>
          {children}
        </motion.div>
      </div>
    </div>
  )
}
