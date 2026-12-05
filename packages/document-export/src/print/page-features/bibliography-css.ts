/** The reference list, shared with the editor's page view (sheet-css.ts). */
export const BIBLIOGRAPHY_CSS = String.raw`
.ul-bibliography-title { break-after: avoid; }
.ul-bib { list-style: none; margin: 0.5em 0 0; padding: 0; }
.ul-bib-item { break-inside: avoid; margin: 0 0 0.45em; }
.ul-bib-numeric .ul-bib-item { display: grid; grid-template-columns: 2.4em 1fr; column-gap: 0.4em; }
.ul-bib-numeric .ul-bib-label { text-align: left; }
.ul-bib-hanging .ul-bib-item { padding-left: 1.5em; text-indent: -1.5em; }
.ul-bib a { color: inherit; text-decoration: none; overflow-wrap: anywhere; }

`
