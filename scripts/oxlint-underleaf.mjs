// Small Oxlint AST rules for Underleaf's design-system tokens and IPC boundary.
// Import cycles, module size, restricted imports, and raw fetch are enforced
// directly by Oxlint's built-in rules in .oxlintrc.json.

const RAW_PALETTE_RE = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|shadow|caret|accent)-(?:neutral|zinc|gray|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g
const ARBITRARY_FONT_SIZE_RE = /\btext-\[\d+(?:\.\d+)?(?:px|rem|em)\]/g
const HANDWRITTEN_SHADOW_RE = /\bshadow-\[/g
const CONTROL_RADIUS_RE = /\brounded-\[\d+(?:\.\d+)?(?:px|rem|em)\]/g
const ALL_CAPS_CLASS_RE = /(?<![\w-])uppercase(?![\w-])/g

function stringValue(node) {
  if (node.type === "Literal" && typeof node.value === "string") return node.value
  if (node.type === "TemplateElement") return node.value.raw ?? ""
  return null
}

function countRule(pattern, message) {
  return {
    meta: {
      type: "problem",
      schema: [{ type: "object", properties: { max: { type: "number" } }, additionalProperties: false }],
    },
    create(context) {
      const max = context.options[0]?.max ?? 0
      const hits = []
      const check = (node) => {
        const text = stringValue(node)
        if (!text) return
        pattern.lastIndex = 0
        for (const _ of text.matchAll(pattern)) hits.push(node)
      }
      return {
        Literal: check,
        TemplateElement: check,
        "Program:exit"() {
          if (hits.length <= max) return
          for (const node of hits.slice(max)) context.report({ node, message })
        },
      }
    },
  }
}

export default {
  meta: { name: "underleaf" },
  rules: {
    "design-raw-palette-color": countRule(RAW_PALETTE_RE, "Use semantic color tokens from src/index.css instead of raw Tailwind palette classes."),
    "design-arbitrary-font-size": countRule(ARBITRARY_FONT_SIZE_RE, "Use the type scale tokens from src/index.css instead of arbitrary text-[...] sizes."),
    "design-handwritten-shadow": countRule(HANDWRITTEN_SHADOW_RE, "Use the elevation shadow utilities from src/index.css instead of shadow-[...]."),
    "design-control-radius": countRule(CONTROL_RADIUS_RE, "Use the standard radius utilities instead of rounded-[...]."),
    "ui-all-caps": {
      meta: { type: "problem" },
      create(context) {
        return {
          Literal(node) {
            if (typeof node.value !== "string") return
            ALL_CAPS_CLASS_RE.lastIndex = 0
            const isCssProp = node.parent?.type === "Property"
              && (node.parent.key?.name === "textTransform" || node.parent.key?.value === "text-transform")
              && node.value === "uppercase"
            if (isCssProp || ALL_CAPS_CLASS_RE.test(node.value)) {
              context.report({ node, message: "Avoid all-caps text (uppercase / text-transform: uppercase) in the UI." })
            }
          },
          TemplateElement(node) {
            const text = node.value.raw ?? ""
            ALL_CAPS_CLASS_RE.lastIndex = 0
            if (ALL_CAPS_CLASS_RE.test(text)) {
              context.report({ node, message: "Avoid all-caps text (uppercase) in the UI." })
            }
          },
        }
      },
    },
    "design-inline-action": {
      meta: { type: "problem" },
      create(context) {
        return {
          JSXOpeningElement(node) {
            if (node.name?.type !== "JSXIdentifier" || node.name.name !== "button") return
            const attr = node.attributes.find((a) => a.type === "JSXAttribute" && a.name?.name === "className")
            if (!attr?.value) return
            const value = attr.value.type === "Literal"
              ? String(attr.value.value ?? "")
              : attr.value.type === "JSXExpressionContainer" && attr.value.expression?.type === "TemplateLiteral"
                ? attr.value.expression.quasis.map((q) => q.value.raw ?? "").join(" ")
                : ""
            if (/\brounded-/.test(value) && /\bhover:bg-/.test(value)) {
              context.report({ node: attr, message: "Compose a shared button/action primitive instead of inline rounded-* hover:bg-* styling." })
            }
          },
        }
      },
    },
    "renderer-generic-ipc": {
      meta: { type: "problem" },
      create(context) {
        return {
          CallExpression(node) {
            if (node.callee?.type !== "Identifier") return
            if (node.callee.name !== "invoke" && node.callee.name !== "on") return
            if (node.arguments[0]?.type === "Literal" && typeof node.arguments[0].value === "string") {
              context.report({ node, message: `Avoid bare ${node.callee.name}("${node.arguments[0].value}") calls; use the typed desktop bridge.` })
            }
          },
        }
      },
    },
  },
}
