#set page(
  paper: "a4",
  margin: (top: 2.5cm, bottom: 2.5cm, left: 2.5cm, right: 2.5cm),
  header: none,
  footer: context {
    let p = counter(page).get().first()
    if p >= 1 {
      align(center)[#(p - 1 + 1 + 0)]
    }
  },
  numbering: "1",
)
#set text(font: "Latin Modern Roman", size: 11pt)
#show math.equation: set text(font: ("New Computer Modern Math", "Latin Modern Math"))
#set par(leading: 0.65em)
#set heading(numbering: none)
#show link: set text(fill: rgb("#1d4ed8"))

#show raw.where(block: true): it => {
  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)
  set text(size: 9pt)
  it
}

==== Heading four

===== Heading five

====== Heading six

TOC follows.

= Browser audit: formatting

$ a &= b + c \ d &= e $

After equation.

#outline(title: [Table of Contents])

== Footnotes and code

First note#footnote[A #strong[bold] note with a #link("https://example.invalid/")[link].]. Second use#footnote[A #strong[bold] note with a #link("https://example.invalid/")[link].].

```javascript
const text = "<>&`$";
console.log(text);
```

#list(indent: 2.4em, marker: none, [☑ Completed], [☐ Pending
#list(indent: 3.5999999999999996em, marker: [•], [nested bullet])])

#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[
  Quoted paragraph
  
  Second paragraph
]

End marker.

== HTML formatting stress

Half red Half green #text(size: 187.50pt)[Giant size]

#super[SUP] #sub[SUB] #highlight[MARK] #box(stroke: 0.5pt + luma(170), radius: 2pt, inset: (x: 2pt, y: 0.5pt))[Ctrl+C] #strike[STRIKE] #underline[UNDER]

#align(right)[
  Right aligned
]

مرحبا بالعالم

#enum(indent: 2.4em, numbering: "1.", [Starts at five], [Jump to nine])

After HTML.

#grid(
  columns: (1.0000fr, 1.0000fr),
  gutter: 12pt,
  [#block[Column ONE]],
  [#block[Column TWO
  
  Column THREE]]
)

Plain clipboard

INSERT

 test

== Table import stress

#table(
  columns: (1fr, 1fr, 1fr),
  inset: 7pt,
  stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },
  table.cell(x: 0, y: 0)[#strong[Wide HEADER]],
  table.cell(x: 1, y: 0)[#strong[Third]],
  table.cell(x: 0, y: 1)[Tall A],
  table.cell(x: 1, y: 1)[#strong[Bold B]],
  table.cell(x: 2, y: 1)[#link("https://example.invalid/")[Link C]],
  table.cell(x: 0, y: 2)[D],
  table.cell(x: 1, y: 2)[E]
)

#table(
  columns: (1fr, 1fr, 1fr),
  inset: 7pt,
  stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },
  table.cell(x: 0, y: 0)[#strong[Wide HEADER]],
  table.cell(x: 1, y: 0)[#strong[Third]],
  table.cell(x: 0, y: 1)[Tall A],
  table.cell(x: 1, y: 1)[#strong[Bold B]],
  table.cell(x: 2, y: 1)[#link("https://example.invalid/")[Link C]],
  table.cell(x: 0, y: 2)[D],
  table.cell(x: 1, y: 2)[E]
)

After merged table.