import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "motion/react"
import { useState, useEffect } from "react"
import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react"

type LoadingState = {
  text: string
}

const LoaderCore = ({
  loadingStates,
  value = 0,
}: {
  loadingStates: LoadingState[]
  value?: number
}) => {
  return (
    <div className="flex relative justify-start mx-auto flex-col w-fit">
      {loadingStates.map((loadingState, index) => {
        const distance = Math.abs(index - value)
        const opacity = Math.max(1 - distance * 0.2, 0)

        return (
          <motion.div
            key={index}
            className="text-left flex gap-3 md:gap-4 mb-3 md:mb-4 items-center"
            initial={{ opacity: 0, y: -(value * 40) }}
            animate={{ opacity, y: -(value * 40) }}
            transition={{ duration: 0.5 }}
          >
            <div className="shrink-0">
              {index > value && (
                <CircleIcon className="size-4 md:size-6 text-muted-foreground/30" />
              )}
              {index <= value && (
                <CheckCircleIcon
                  className={cn(
                    "size-4 md:size-6 text-muted-foreground/40",
                    value === index && "text-primary"
                  )}
                />
              )}
            </div>
            <span
              className={cn(
                "text-xs md:text-lg text-muted-foreground/60",
                value === index && "text-foreground"
              )}
            >
              {loadingState.text}
            </span>
          </motion.div>
        )
      })}
    </div>
  )
}

export function MultiStepLoader({
  loadingStates,
  loading,
  duration = 2000,
  loop = true,
  className,
}: {
  loadingStates: LoadingState[]
  loading?: boolean
  duration?: number
  loop?: boolean
  className?: string
}) {
  const [currentState, setCurrentState] = useState(0)

  useEffect(() => {
    if (!loading) {
      setCurrentState(0)
      return
    }
    const timeout = setTimeout(() => {
      setCurrentState((prevState) =>
        loop
          ? prevState === loadingStates.length - 1
            ? 0
            : prevState + 1
          : Math.min(prevState + 1, loadingStates.length - 1)
      )
    }, duration)

    return () => clearTimeout(timeout)
  }, [currentState, loading, loop, loadingStates.length, duration])

  return (
    <AnimatePresence mode="wait">
      {loading && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn("w-full", className)}
        >
          <LoaderCore value={currentState} loadingStates={loadingStates} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
