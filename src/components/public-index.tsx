import type { ReactNode } from "react"

export function PublicIndex({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl pt-10 pb-12">
      <header className="mb-8">
        <h1 className="font-title text-3xl tracking-tight md:text-4xl">{title}</h1>
        <p className="mt-2 max-w-prose text-muted-foreground">{description}</p>
      </header>
      {children}
    </div>
  )
}
