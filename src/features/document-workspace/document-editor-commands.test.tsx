import { render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { createPlateEditor, ParagraphPlugin, Plate } from "platejs/react"
import { BlockSelectionPlugin } from "@platejs/selection/react"

import { CommandMenuContext, type Command } from "@/components/command-menu-context"
import { EDITOR_ACTIONS } from "@/editor/action-registry"
import { createCommandBus } from "@/features/commands/command-bus"
import { DocumentEditorCommands } from "./document-editor-commands"

describe("DocumentEditorCommands", () => {
  it("registers a Version history palette command that runs the version history command", () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin, BlockSelectionPlugin], value: [{ id: "a", type: "p", children: [{ text: "x" }] }] as never })
    const bus = createCommandBus()
    const run = vi.fn()
    bus.register({ id: EDITOR_ACTIONS.versionHistory.id, execute: run })
    let registered: Command[] = []
    const registerCommands = (_group: string, commands: Command[]) => { registered = commands; return () => {} }

    render(
      <CommandMenuContext value={{ open: false, setOpen: () => {}, registerCommands }}>
        <Plate editor={editor}>
          <DocumentEditorCommands
            editor={editor as never}
            commandBus={bus}
            showBlocksNav
            hasPreview={false}
            onToggleBlocksNav={() => {}}
            onOpenPreview={() => {}}
          />
        </Plate>
      </CommandMenuContext>,
    )

    const command = registered.find((entry) => entry.label === "Version history")
    expect(command).toBeDefined()
    command!.onSelect()
    expect(run).toHaveBeenCalledTimes(1)
  })
})
