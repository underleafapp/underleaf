"use client"

import { motion, useMotionValue, useSpring, useTransform } from "motion/react"
import { useReducedMotion } from "@/lib/motion"
import { cn } from "@/lib/utils"

export type FluidGradientTextProps = {
  /** Text content rendered inside the SVG. */
  text: string
  /**
   * SVG viewBox width used to scale the gradient and text layout.
   * @default 1200
   * */
  svgViewBoxWidth?: number
  /**
   * SVG viewBox height used as the base text size.
   * @default 300
   * */
  svgViewBoxHeight?: number
  className?: string
}

export function FluidGradientText({
  text,
  svgViewBoxWidth = 1200,
  svgViewBoxHeight = 300,
  className,
}: FluidGradientTextProps) {
  const reducedMotion = useReducedMotion()
  const mouseX = useMotionValue(0.5)
  const mouseY = useMotionValue(0.5)

  const springX = useSpring(useTransform(mouseX, [0, 1], [0, svgViewBoxWidth]), {
    stiffness: 120,
    damping: 22,
  })

  const springY = useSpring(useTransform(mouseY, [0, 1], [0, svgViewBoxHeight]), {
    stiffness: 120,
    damping: 22,
  })

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return
    const rect = event.currentTarget.getBoundingClientRect()
    mouseX.set((event.clientX - rect.left) / rect.width)
    mouseY.set((event.clientY - rect.top) / rect.height)
  }

  const handleMouseLeave = () => {
    if (reducedMotion) return
    mouseX.set(0.5)
    mouseY.set(0.5)
  }

  return (
    <div
      className={cn(
        "relative size-full overflow-hidden flex items-center justify-center select-none",
        className
      )}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <svg
        className="w-full h-full"
        viewBox={`0 0 ${svgViewBoxWidth} ${svgViewBoxHeight}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <motion.linearGradient
            id="fluid_pixel_gradient"
            x1={reducedMotion ? svgViewBoxWidth / 2 : springX}
            y1={reducedMotion ? svgViewBoxHeight / 2 : springY}
            x2={svgViewBoxWidth / 2}
            y2={svgViewBoxHeight}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
            <stop offset="45%" stopColor="var(--primary)" stopOpacity="0.9" />
            <stop offset="75%" stopColor="currentColor" stopOpacity="1" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.3" />
          </motion.linearGradient>

          <filter id="pixel_glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Ambient glow text layer */}
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--primary)"
          fillOpacity="0.12"
          filter="url(#pixel_glow)"
          style={{
            fontFamily: "'Geist Pixel Circle', var(--font-pixel), monospace",
            fontSize: svgViewBoxHeight * 0.6,
            letterSpacing: "0.02em",
          }}
        >
          {text}
        </text>

        {/* Main sharp text layer */}
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          stroke="currentColor"
          strokeOpacity="0.15"
          strokeWidth="1.5"
          fill="url(#fluid_pixel_gradient)"
          style={{
            fontFamily: "'Geist Pixel Circle', var(--font-pixel), monospace",
            fontSize: svgViewBoxHeight * 0.6,
            letterSpacing: "0.02em",
          }}
        >
          {text}
        </text>
      </svg>
    </div>
  )
}
