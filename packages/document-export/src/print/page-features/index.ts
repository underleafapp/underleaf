import { BaseH1Plugin, BaseH2Plugin, BaseH3Plugin, BaseH4Plugin, BaseH5Plugin, BaseH6Plugin } from "@platejs/basic-nodes"
import { BaseTocPlugin } from "@platejs/toc"
import { createSlatePlugin, type AnyPluginConfig, type Value } from "platejs"
import type { ReferenceNumbering } from "@underleaf/document-core/numbering"
import {
  BibliographyElementPrint,
  CiteElementPrint,
  FootnoteAgainElementPrint,
  FootnoteElementPrint,
  HeadingElementsPrint,
  RefElementPrint,
  TocElementPrint,
} from "./elements"
import { FOOTNOTE_AGAIN_KEY, FOOTNOTE_KEY, prepareFootnotes } from "./footnotes"

export { captionLabel, headingNumber, blockAnchor } from "./numbers"
export { citationAnchor, tocEntries, PageSlot, type TocEntry } from "./elements"
export { prepareFootnotes, FOOTNOTE_KEY, FOOTNOTE_AGAIN_KEY, type FootnoteResult } from "./footnotes"

/**
 * Page-aware print features: footnotes at the foot of their page, numbered
 * headings, cross references (including "page 4"), citations, the reference
 * list and a table of contents with page numbers. The print kit spreads
 * these last, so they replace the plain static components.
 */
export const PAGE_FEATURE_PLUGINS: readonly AnyPluginConfig[] = [
  BaseH1Plugin.withComponent(HeadingElementsPrint.h1),
  BaseH2Plugin.withComponent(HeadingElementsPrint.h2),
  BaseH3Plugin.withComponent(HeadingElementsPrint.h3),
  BaseH4Plugin.withComponent(HeadingElementsPrint.h4),
  BaseH5Plugin.withComponent(HeadingElementsPrint.h5),
  BaseH6Plugin.withComponent(HeadingElementsPrint.h6),
  BaseTocPlugin.withComponent(TocElementPrint),
  createSlatePlugin({ key: "ref", node: { isElement: true, isInline: true, isVoid: true } }).withComponent(RefElementPrint),
  createSlatePlugin({ key: "cite", node: { isElement: true, isInline: true, isVoid: true } }).withComponent(CiteElementPrint),
  createSlatePlugin({ key: "bibliography", node: { isElement: true, isVoid: true } }).withComponent(BibliographyElementPrint),
  createSlatePlugin({ key: FOOTNOTE_KEY, node: { isElement: true, isInline: true } }).withComponent(FootnoteElementPrint),
  createSlatePlugin({ key: FOOTNOTE_AGAIN_KEY, node: { isElement: true, isInline: true, isVoid: true } }).withComponent(FootnoteAgainElementPrint),
]

/**
 * Rewrites the document for print before the static editor renders it:
 * footnote references become inline notes carrying their text. Unchanged
 * subtrees keep their identity.
 */
export function preparePrintValue(value: Value, _numbering?: ReferenceNumbering): Value {
  return prepareFootnotes(value).value
}

/**
 * Styles for the page features. Footnote rules use the CSS Paged Media
 * footnote syntax that Paged.js implements; the footnote area itself is
 * Paged.js's `.pagedjs_footnote_area`.
 */
export const PAGE_FEATURES_CSS = String.raw`
.ul-footnote {
  float: footnote;
  footnote-display: block;
  font-size: 0.8em;
  line-height: 1.35;
  font-weight: normal;
  font-style: normal;
  text-align: left;
  text-indent: 0;
}
.ul-footnote::footnote-call {
  content: attr(data-n);
  vertical-align: super;
  font-size: 0.68em;
  line-height: 0;
}
.ul-footnote::footnote-marker {
  content: attr(data-n) ". ";
}
.pagedjs_footnote_content:not(.pagedjs_footnote_empty) {
  padding-top: 0.6em;
  margin-top: 0.9em;
  background: linear-gradient(currentColor, currentColor) top left / 33% 0.5pt no-repeat;
}
[data-footnote-call] { color: inherit; text-decoration: none; }
.ul-footnote-again a {
  vertical-align: super;
  font-size: 0.68em;
  line-height: 0;
  color: inherit;
  text-decoration: none;
}

.ul-heading-number { margin-right: 0.3em; }

.ul-ref, .ul-cite { color: inherit; text-decoration: none; }
.ul-broken { color: #b91c1c; }

.ul-bibliography-title { break-after: avoid; }
.ul-bib { list-style: none; margin: 0.5em 0 0; padding: 0; }
.ul-bib-item { break-inside: avoid; margin: 0 0 0.45em; }
.ul-bib-numeric .ul-bib-item { display: grid; grid-template-columns: 2.4em 1fr; column-gap: 0.4em; }
.ul-bib-numeric .ul-bib-label { text-align: left; }
.ul-bib-hanging .ul-bib-item { padding-left: 1.5em; text-indent: -1.5em; }
.ul-bib a { color: inherit; text-decoration: none; overflow-wrap: anywhere; }

.ul-toc-title { break-after: avoid; }
.ul-toc-list { list-style: none; margin: 0; padding: 0; }
.ul-toc-entry { margin: 0.3em 0; break-inside: avoid; }
.ul-toc-entry a { display: flex; align-items: baseline; color: inherit; text-decoration: none; }
.ul-toc-level-1 { font-weight: 600; margin-top: 0.6em; }
.ul-toc-level-2 { padding-left: 1.5em; }
.ul-toc-level-3 { padding-left: 3em; }
.ul-toc-level-4, .ul-toc-level-5, .ul-toc-level-6 { padding-left: 4.5em; }
.ul-toc-number { min-width: 2.2em; margin-right: 0.4em; font-variant-numeric: tabular-nums; }
.ul-toc-leader { flex: 1; margin: 0 0.4em; border-bottom: 1px dotted currentColor; transform: translateY(-0.25em); opacity: 0.6; }
.ul-toc-level-1 .ul-toc-leader { opacity: 0.35; }
.ul-page { font-variant-numeric: tabular-nums; }
`
