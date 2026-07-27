import { type ReactNode } from "react"
import { useDrag } from "@use-gesture/react"
import { motion, useMotionValue, useSpring } from "motion/react"
import { PencilIcon, TrashIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"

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
        "flex items-center justify-center size-9 rounded-lg transition-colors",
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
  const springX = useSpring(x, { stiffness: 300, damping: 30 })

  const bind = useDrag(
    ({ active, offset: [ox] }) => {
      if (active) {
        x.set(Math.max(-120, Math.min(0, ox)))
      } else {
        if (ox < -60) {
          x.set(-120)
          try { navigator.vibrate?.(15) } catch {}
        } else {
          x.set(0)
        }
      }
    },
    {
      axis: "x",
      rubberband: 0.15,
      from: () => [x.get(), 0],
      bounds: { left: -120, right: 0 },
      threshold: 10,
    },
  )

  const handleAction = (action: () => void) => {
    action()
    x.set(0)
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
        <motion.div style={{ x: springX }}>
          {children}
        </motion.div>
      </div>
    </div>
  )
}
