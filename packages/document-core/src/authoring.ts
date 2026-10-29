/**
 * The curated block set agents should use for academic documents. Every
 * listed block has a fixed rendering and static checks, so an agent does
 * not need to inspect the PDF to trust it. Other node types still exist for
 * general editing; they are just not recommended for papers.
 */
export const ACADEMIC_AUTHORING_PROFILE = Object.freeze({
  profile: "academic" as const,
  blocks: [
    { type: "h1-h6", use: "Sections. Set publishing.headingNumbering (e.g. \"1.1\") for numbered sections." },
    { type: "p", use: "Body text, including inline_equation, footnote, ref and cite inline nodes." },
    { type: "li", use: "Bulleted or numbered lists (p with listStyleType)." },
    { type: "equation", use: "Display math as LaTeX in texExpression. Numbered (1), (2), … automatically; \\tag{} overrides one number." },
    { type: "img", use: "Figures. Give a caption; a referenced image is always a numbered figure." },
    { type: "table", use: "Tables. Captions render above the table, as journals expect." },
    { type: "code_block", use: "Source listings." },
    { type: "ref", use: "Inline cross-reference: { type: \"ref\", target: \"<node id>\" } renders \"Figure 2\", \"Table 1\", \"Equation (3)\" or \"Section 2.1\"." },
    { type: "cite", use: "Inline citation: { type: \"cite\", keys: [\"smith2020\"], locator?: \"p. 4\", form?: \"prose\" }." },
    { type: "bibliography", use: "One per document, where the reference list should appear. Holds entries { key, type, title, authors, year, venue, … } and a style such as \"ieee\" or \"apa\"." },
    { type: "footnoteDefinition", use: "Footnote text, referenced by footnote inline nodes." },
    { type: "toc", use: "Table of contents." },
    { type: "pagebreak", use: "Explicit page break." },
  ],
  avoid: ["callout", "toggle", "barchart", "column_group", "drawing", "video", "audio", "media_embed", "file", "date"],
  guidance: [
    "Never write numbers for figures, tables, equations, sections or citations by hand; use ref and cite so numbering stays correct.",
    "Ref targets are node IDs. Only headings, equations, figures (img, mermaid, drawing) and tables can be referenced.",
    "Every operation result lists broken refs and unknown citation keys in diagnostics; fix those before rendering.",
    "After rendering, diagnostics with code typst-layout or severity error identify the block to fix; an empty list means the layout is sound.",
  ],
})
