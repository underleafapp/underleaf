import { Mark, InputRule, PasteRule, mergeAttributes } from "@tiptap/core"

export interface DynamicVariableOptions {
  HTMLAttributes: Record<string, any>
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    dynamicVariable: {
      setDynamicVariable: (attributes?: Record<string, any>) => ReturnType
      unsetDynamicVariable: () => ReturnType
      toggleDynamicVariable: () => ReturnType
    }
  }
}

const VARIABLE_REGEX = /\{\{(\w+(?::[^}]+)?)\}\}/

export const DynamicVariable = Mark.create<DynamicVariableOptions>({
  name: "dynamicVariable",

  addOptions() {
    return {
      HTMLAttributes: {},
    }
  },

  parseHTML() {
    return [{ tag: "span[data-dynamic-variable]" }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-dynamic-variable": "",
      }),
      0,
    ]
  },

  addCommands() {
    return {
      setDynamicVariable:
        (attributes) =>
        ({ commands }) => {
          return commands.setMark(this.name, attributes)
        },
      unsetDynamicVariable:
        () =>
        ({ commands }) => {
          return commands.unsetMark(this.name)
        },
      toggleDynamicVariable:
        () =>
        ({ commands }) => {
          return commands.toggleMark(this.name)
        },
    }
  },

  addInputRules() {
    return [
      new InputRule({
        find: new RegExp(VARIABLE_REGEX.source + "$"),
        handler: ({ state, range, match }) => {
          if (!match || !range) return
          const { tr } = state
          tr.addMark(range.from, range.to, this.type.create())
          tr.removeStoredMark(this.type)
        },
      }),
    ]
  },

  addPasteRules() {
    return [
      new PasteRule({
        find: new RegExp(VARIABLE_REGEX.source, "g"),
        handler: ({ state, range, match }) => {
          if (!match || !range) return
          const { tr } = state
          tr.addMark(range.from, range.to, this.type.create())
          tr.removeStoredMark(this.type)
        },
      }),
    ]
  },
})
