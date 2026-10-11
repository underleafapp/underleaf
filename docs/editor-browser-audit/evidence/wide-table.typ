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
#set text(font: "Caveat", size: 11pt)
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
  columns: (1fr, 1fr, 474pt),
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

2026-10-02 

#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 3pt + rgb("#64748b"), rest: 0.5pt + rgb("#f8fafc")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [⚠️],
    [Warning]
  )
]

Callout #strong[bold] and #emph[italic].

#stack(dir: ttb, spacing: 0pt)[
  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Quarterly Results]
  #v(0.2cm)
  #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
    #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
    #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[60]]
    #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[45]]
    #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[30]]
    #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[15]]
    #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[0]]
    #place(top + left, dx: 2.84cm, dy: 4.63cm)[
      #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 0.38cm, stroke: none, radius: 1.00pt)
    ]
    #place(top + left, dx: 3.13cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Q1]]
    #place(top + left, dx: 5.09cm, dy: 4.89cm)[
      #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 0.11cm, stroke: none, radius: 1.00pt)
    ]
    #place(top + left, dx: 5.38cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Q2]]
    #place(top + left, dx: 7.34cm, dy: 1.85cm)[
      #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 3.15cm, stroke: none, radius: 1.00pt)
    ]
    #place(top + left, dx: 7.63cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Q3]]
    #place(top + left, dx: 9.59cm, dy: 0.50cm)[
      #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 4.50cm, stroke: none, radius: 1.00pt)
    ]
    #place(top + left, dx: 9.88cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Q4]]
  ]
]

```python
if True:
    print("four spaces")
    if True:
        print("eight spaces")
```

#pagebreak()

#image("/images/drawing_4b556d6f-0c53-4593-8af3-7d6a28deb62a_f4744b673448f1bf3d9eba7b495e128f82eca82b16d236fb0610ade26cbafcb8.svg", width: 100%)