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

= Third editor stress audit

Selection probe: make unusual edits here.

#block[
  #set text(font: "Source Serif 4")
  #text(size: 18pt)[Numeric size and Source Serif font]
]

#block[
  #set text(font: "Caveat")
  Caveat family ID
]

#text(font: "Caveat")[#text(size: 18pt)[Leaf Caveat numeric font]]

HSL yellow highlight \/ rem size

#block[
  #set par(leading: 1em)
  Explicit 1.0 line height#linebreak()Second line#linebreak()Third line
]

#enum(indent: 2.4em, numbering: "1.", [List zero], [List continued
#enum(indent: 3.5999999999999996em, numbering: "a.", [Nested lower-alpha])])

#enum(indent: 2.4em, numbering: "I.", [Roman item])

#list(indent: 2.4em, marker: [•], [#text(fill: luma(115))[Empty list item]])

#block(
  fill: rgb("#ffff00"),
  stroke: (left: 3pt + rgb("#64748b"), rest: 0.5pt + rgb("#f8fafc")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [⚠️],
    [Nested callout text
    
    Second callout paragraph]
  )
]

#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[
  Quote first paragraph
  
  Quote second paragraph
]

#box(stroke: 0.5pt + luma(170), radius: 2pt, inset: (x: 2pt, y: 0.5pt))[Keyboard shortcut ]#underline[underline]#sub[ sub]#super[ super]

#grid(
  columns: (1.0000fr, 1.0000fr),
  gutter: 12pt,
  [#block[Column one]],
  [#block[Column two]]
)

#figure(
  table(
    columns: (120fr, 120fr, 120fr,),
    rows: (auto, auto, auto,),
    inset: 7pt,
    stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },
    table.cell(x: 0, y: 0, fill: rgb("#fff"))[#strong[Header A]],
    table.cell(x: 1, y: 0)[#strong[Header B]],
    table.cell(x: 2, y: 0)[#strong[Header C]],
    table.cell(x: 0, y: 1)[A1],
    table.cell(x: 1, y: 1)[B1],
    table.cell(x: 2, y: 1)[C1],
    table.cell(x: 0, y: 2)[A2],
    table.cell(x: 1, y: 2)[B2],
    table.cell(x: 2, y: 2)[C2]
  ),
  caption: [Table caption line one#linebreak()line two],
  supplement: [Table],
)

#figure(
  [#stack(dir: ttb, spacing: 0pt)[
    #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Chart edge cases]
    #v(0.2cm)
    #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
      #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
      #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
      #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[3]]
      #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[1.5]]
      #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[0]]
      #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[-1.5]]
      #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[-3]]
      #place(top + left, dx: 3.17cm, dy: 2.73cm)[
        #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 0.02cm, stroke: none, radius: 1.00pt)
        #place(top + left, dx: 0pt, dy: -10pt)[#text(size: 6pt)[0]]
      ]
      #place(top + left, dx: 4.75cm, dy: 0.50cm)[
        #rect(fill: rgb("#EF4444"), width: 1.34cm, height: 2.25cm, stroke: none, radius: 1.00pt)
        #place(top + left, dx: 0pt, dy: -10pt)[#text(size: 6pt)[3]]
      ]
      #place(top + left, dx: 4.25cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[A]]
      #place(top + left, dx: 7.67cm, dy: 2.73cm)[
        #rect(fill: rgb("#3B82F6"), width: 1.34cm, height: 0.02cm, stroke: none, radius: 1.00pt)
        #place(top + left, dx: 0pt, dy: -10pt)[#text(size: 6pt)[0]]
      ]
      #place(top + left, dx: 9.25cm, dy: 2.75cm)[
        #rect(fill: rgb("#EF4444"), width: 1.34cm, height: 2.25cm, stroke: none, radius: 1.00pt)
        #place(top + left, dx: 0pt, dy: 65.8pt)[#text(size: 6pt)[-3]]
      ]
      #place(top + left, dx: 8.75cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[B]]
      #place(top + left, dx: 2.5cm, dy: 0.10cm)[#box(baseline: 20%)[#rect(fill: rgb("#3B82F6"), width: 0.25cm, height: 0.25cm, stroke: none, radius: 0.5pt)] #text(size: 7pt, fill: luma(120))[Set 1]]
      #place(top + left, dx: 6.3cm, dy: 0.10cm)[#box(baseline: 20%)[#rect(fill: rgb("#EF4444"), width: 0.25cm, height: 0.25cm, stroke: none, radius: 0.5pt)] #text(size: 7pt, fill: luma(120))[Set 2]]
    ]
  ]],
  caption: [Array settings probe],
  supplement: [Figure],
)

#figure(
  context { let pic = image("/images/img_r3-48_113cda0510856e7c694d11487ad89046a4a1e30b785e0b0aa737679d67955def.png", width: 225pt); if measure(pic).height > 227mm { image("/images/img_r3-48_113cda0510856e7c694d11487ad89046a4a1e30b785e0b0aa737679d67955def.png", width: 225pt, height: 227mm, fit: "contain") } else { pic } },
  caption: [#strong[Bold caption]#emph[ italic caption]],
  supplement: [Figure],
)

#context { let pic = image("/images/img_r3-49_5b924ab791e0725e7aa960110ded3d144c95bed0ee98ae15998b0cebf242f48d.svg", width: 135pt); if measure(pic).height > 242mm { image("/images/img_r3-49_5b924ab791e0725e7aa960110ded3d144c95bed0ee98ae15998b0cebf242f48d.svg", width: 135pt, height: 242mm, fit: "contain") } else { pic } }

```js
console.log("hello");
```

#figure(
  $ x^2 + y^2 = z^2 $,
  caption: [Equation caption],
  supplement: [Equation],
)

#outline(title: [Custom outline title])

End of third audit