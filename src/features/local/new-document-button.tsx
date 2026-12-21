import { Spinner } from "@/components/ui/spinner"
import { PlusIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"

/** "New document". Its look is set afterwards in the editor's Document tab. */
export function NewDocumentButton({ busy, disabled, onCreate }: { busy: boolean; disabled: boolean; onCreate: () => void }) {
  return (
    <Button variant="brand" onClick={onCreate} disabled={disabled}>
      {busy ? <Spinner size="sm" aria-hidden /> : <PlusIcon className="size-4" />}
      New document
    </Button>
  )
}
