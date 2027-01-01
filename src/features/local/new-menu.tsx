import { useState } from "react"
import { CaretDownIcon, PlusIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { canDraft, DraftComposer } from "./draft-composer"

/** Every way to start a document, in one menu: blank, from a template, drafted by Chipi, or from a file. */
export function NewMenu({ open, onOpenChange, busy, disabled, onCreate, onTemplates, onImport, onDrafting }: {
  open: boolean
  onOpenChange(open: boolean): void
  busy: boolean
  disabled: boolean
  onCreate(): void
  onTemplates(): void
  onImport(): void
  onDrafting(busy: boolean): void
}) {
  const [drafting, setDrafting] = useState(false)
  return (
    <>
      <DropdownMenu open={open && !disabled} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger render={<Button variant="brand" size="sm" disabled={disabled} />}>
          {busy ? <Spinner size="sm" aria-hidden /> : <PlusIcon className="size-4" />}New<CaretDownIcon className="size-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem onClick={onCreate}>Blank Document</DropdownMenuItem>
          <DropdownMenuItem onClick={onTemplates}>From Template…</DropdownMenuItem>
          {canDraft() ? <DropdownMenuItem onClick={() => setDrafting(true)}>Draft with Chipi…</DropdownMenuItem> : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onImport}>Import…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={drafting} onOpenChange={setDrafting}>
        <DialogContent className="gap-3 p-4 sm:max-w-[480px]">
          <DialogTitle>Draft with Chipi</DialogTitle>
          <DialogDescription className="text-ui text-muted-foreground">Say what you need, and Chipi writes the first draft in a new document.</DialogDescription>
          <DraftComposer disabled={disabled} onBusy={onDrafting} />
        </DialogContent>
      </Dialog>
    </>
  )
}
