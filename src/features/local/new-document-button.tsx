import { useEffect } from "react"
import { CaretDownIcon, CheckIcon, PlusIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { BUILT_IN_STYLES } from "@underleaf/document-core/style"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useStyleLibrary } from "@/features/styles/style-library"

/**
 * "New document" in the person's default style, with a menu to start one in
 * any other style. This is where page templates used to be picked.
 */
export function NewDocumentButton({ busy, disabled, onCreate }: { busy: boolean; disabled: boolean; onCreate: (styleId?: string) => void }) {
  const { saved, defaultStyleId, status, load } = useStyleLibrary()
  useEffect(() => { if (status === "idle") void load() }, [load, status])
  const current = defaultStyleId ?? "builtin:classic"
  const item = (style: { id: string; name: string; description: string }) => (
    <DropdownMenuItem key={style.id} onClick={() => onCreate(style.id)} title={style.description}>
      <span className="flex-1">{style.name}</span>
      {style.id === current && <CheckIcon className="size-3.5 text-muted-foreground" aria-label="Default" />}
    </DropdownMenuItem>
  )
  return (
    <div className="flex items-center">
      <Button variant="brand" className="rounded-r-none pr-3" onClick={() => onCreate()} disabled={disabled}>
        {busy ? <SpinnerGapIcon className="size-4 animate-spin" /> : <PlusIcon className="size-4" />}
        New document
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="brand" size="icon" aria-label="New document in a style" disabled={disabled} className="rounded-l-none border-l border-brand-foreground/20" />}>
          <CaretDownIcon className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-96 min-w-52">
          <DropdownMenuGroup>
            <DropdownMenuLabel>New document in</DropdownMenuLabel>
            {BUILT_IN_STYLES.map(item)}
          </DropdownMenuGroup>
          {saved.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Your styles</DropdownMenuLabel>
                {saved.map(item)}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
