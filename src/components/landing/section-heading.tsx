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
      <Reveal as="h2" className="font-display text-3xl sm:text-4xl md:text-5xl font-medium text-foreground text-balance">
        {title}
      </Reveal>
      {description && (
        <Reveal as="p" delay={150} className="text-sm sm:text-base md:text-lg text-muted-foreground max-w-2xl leading-relaxed">
          {description}
        </Reveal>
      )}
    </div>
  )
}
