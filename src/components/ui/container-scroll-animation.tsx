"use client"

import React, { useRef } from "react"
import { useScroll, useTransform, motion } from "motion/react"
import { useReducedMotion } from "@/lib/motion"

export const ContainerScroll = ({
  titleComponent,
  children,
}: {
  titleComponent: string | React.ReactNode
  children: React.ReactNode
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({
    target: containerRef,
  })
  const reducedMotion = useReducedMotion()

  const rotateX = useTransform(scrollYProgress, [0, 1], [25, 0])

  return (
    <div
      className="min-h-[28rem] sm:h-[60rem] md:h-[72rem] flex items-center justify-center relative p-0 sm:p-6 md:px-20 md:py-10"
      ref={containerRef}
    >
      <div className="w-full [perspective:1000px]">
        <div className="text-center">{titleComponent}</div>
        <motion.div
          style={{ rotateX: reducedMotion ? 0 : rotateX }}
          className="max-w-5xl mt-6 md:mt-12 mx-auto h-auto w-full rounded-xl border border-border/40 bg-card shadow-md [transform-style:preserve-3d] [will-change:transform]"
        >
          {children}
        </motion.div>
      </div>
    </div>
  )
}
