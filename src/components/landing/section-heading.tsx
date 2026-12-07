import { cn } from "@/lib/utils"
import { Reveal } from "@/components/landing/motion"

interface SectionHeadingProps {
  title: string
  description?: string
  className?: string
}

export function SectionHeading({ title, description, className }: SectionHeadingProps) {
  return (
    <div className={cn("flex flex-col items-center text-center gap-3", className)}>
      <Reveal as="h2" className="font-display text-[clamp(2.5rem,6vw,5rem)] leading-[1.05] font-normal tracking-[-0.02em] text-foreground text-balance">
        {title}
      </Reveal>
      {description && (
        <Reveal as="p" delay={150} className="text-lg md:text-2xl text-muted-foreground max-w-3xl text-balance leading-relaxed">
          {description}
        </Reveal>
      )}
    </div>
  )
}
