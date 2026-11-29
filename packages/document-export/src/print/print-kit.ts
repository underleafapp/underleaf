import { BaseLinkPlugin } from "@platejs/link"
import { BaseImagePlugin } from "@platejs/media"
import { BaseTablePlugin } from "@platejs/table"
import { BaseTogglePlugin } from "@platejs/toggle"
import { BaseColumnItemPlugin, BaseColumnPlugin } from "@platejs/layout"
import { createSlatePlugin, type AnyPluginConfig } from "platejs"
import { HEADLESS_STATIC_EDITOR_KIT } from "../headless-editor-kit"
import { HeadlessEquationPlugin, HeadlessInlineEquationPlugin, ToggleElementDocx } from "../headless-static-elements"
import { htmlTableProperties } from "../html-node-properties"
import {
  PrintChartElement,
  PrintColumnElement,
  PrintColumnGroupElement,
  PrintDrawingElement,
  PrintEquationElement,
  PrintImageElement,
  PrintLinkElement,
  PrintInlineEquationElement,
  PrintMermaidElement,
  PrintPlotElement,
  PrintTableElement,
} from "./print-elements"
import { PAGE_FEATURE_PLUGINS } from "./page-features"

const printOverrides: readonly AnyPluginConfig[] = [
  createSlatePlugin({ key: "mermaid", node: { isElement: true, isVoid: true } }).withComponent(PrintMermaidElement),
  createSlatePlugin({ key: "drawing", node: { isElement: true, isVoid: true } }).withComponent(PrintDrawingElement),
  createSlatePlugin({ key: "barchart", node: { isElement: true, isVoid: true } }).withComponent(PrintChartElement),
  createSlatePlugin({ key: "plot", node: { isElement: true, isVoid: true } }).withComponent(PrintPlotElement),
  BaseImagePlugin.withComponent(PrintImageElement),
  BaseLinkPlugin.withComponent(PrintLinkElement),
  BaseTablePlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlTableProperties(element) } } } }).withComponent(PrintTableElement),
  BaseColumnPlugin.withComponent(PrintColumnGroupElement),
  BaseColumnItemPlugin.withComponent(PrintColumnElement),
  HeadlessEquationPlugin.withComponent(PrintEquationElement),
  HeadlessInlineEquationPlugin.withComponent(PrintInlineEquationElement),
  // Paper cannot be clicked open, so a toggle prints expanded: its title in bold, then its body.
  BaseTogglePlugin.withComponent(ToggleElementDocx),
]

function keyOf(plugin: AnyPluginConfig): string {
  return (plugin as { key: string }).key
}

/**
 * The static kit with print components. Later entries replace earlier ones
 * with the same key, so page features (footnotes, refs, citations, TOC,
 * heading numbers) override the base print components.
 */
export const HEADLESS_PRINT_EDITOR_KIT: readonly AnyPluginConfig[] = (() => {
  const overrides = [...printOverrides, ...PAGE_FEATURE_PLUGINS]
  const replaced = new Map(overrides.map((plugin) => [keyOf(plugin), plugin]))
  const base = HEADLESS_STATIC_EDITOR_KIT.map((plugin) => replaced.get(keyOf(plugin)) ?? plugin)
  const present = new Set(HEADLESS_STATIC_EDITOR_KIT.map(keyOf))
  return [...base, ...[...replaced.values()].filter((plugin) => !present.has(keyOf(plugin)))]
})()

