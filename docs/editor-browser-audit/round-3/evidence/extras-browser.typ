#set page(
  paper: "a5",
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
#set text(font: "Source Serif 4", size: 16pt)
#show math.equation: set text(font: ("New Computer Modern Math", "Latin Modern Math"))
#set par(leading: 1.2em)
#set heading(numbering: none)
#show link: set text(fill: rgb("#1d4ed8"))

#show raw.where(block: true): it => {
  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)
  set text(size: 9pt)
  it
}

= Nested and import stress

#enum(indent: 2.4em, numbering: "1.", [First numbered item], [Second numbered item], [Third numbered item])

#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 3pt + rgb("#64748b"), rest: 0.5pt + rgb("#f8fafc")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [ℹ️],
    [Alpha 
    
    #strong[bold]
    
     omega]
  )
]

#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[
  Quote alpha 
  
  #emph[emphasis]
  
   omega
]

#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 3pt + rgb("#64748b"), rest: 0.5pt + rgb("#f8fafc")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [💡],
    [Callout link 
    
    #link("https://example.com")[web destination]
    
     and math 
    
    $a + b$
    
     end]
  )
]

#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 2.5pt + rgb("#94a3b8"), rest: 0.5pt + rgb("#e2e8f0")),
  inset: (x: 10pt, y: 8pt),
  radius: (right: 4pt),
)[
  #text(fill: rgb("#64748b"))[▾ ] Toggle title
  
  == Nested toggle heading
  
  Toggle child text
]

#grid(
  columns: (0.6000fr, 1.4000fr),
  gutter: 12pt,
  [#block[== Nested column heading
  
  Column body]],
  [#block[Other column body]]
)

#outline(title: [Nested table of contents])

== Anchor destination

#link("#block-x3-21")[Go to internal destination]

#list(indent: 2.4em, marker: none, [☑ #text(fill: luma(120))[#strike[Completed round three task]]])

Repeated note #footnote[Footnote text with bold] <underleaf-note-1>

#figure(
  context { let pic = image("/images/mermaid_x3-29_e41028517fef58bfb882d71e899978e5234804f3149f97cdef217bfdc9d1373f.svg", width: 100%); if measure(pic).height > 140mm { image("/images/mermaid_x3-29_e41028517fef58bfb882d71e899978e5234804f3149f97cdef217bfdc9d1373f.svg", width: 100%, height: 140mm, fit: "contain") } else { pic } },
  caption: [Mermaid caption],
  supplement: [Figure],
)

#figure(
  context { let pic = image("/images/drawing_x3-30_fdc7b664fcab3878f2a616d2c2e91f8f9034fa6601a55c246c23844e272be165.svg", width: 100%); if measure(pic).height > 140mm { image("/images/drawing_x3-30_fdc7b664fcab3878f2a616d2c2e91f8f9034fa6601a55c246c23844e272be165.svg", width: 100%, height: 140mm, fit: "contain") } else { pic } },
  caption: [Drawing caption],
  supplement: [Figure],
)

Math $x^2 + frac(a, b)$ after

#figure(
  $ frac(a, b) = c $,
  caption: [Ratio equation],
  supplement: [Equation],
)

#pagebreak()

After page break

#block[
  #set text(font: "Source Serif 4")
  #align(right)[
    #block[
      #set par(leading: 2em)
      #text(size: 18pt)[Word style probe]
    ]
  ]
]

#highlight(fill: rgb("#00ff00"))[#text(fill: rgb("#ff0000"))[Colored]]#strong[ STRONG]#emph[ emphasis]` code`#underline[ underlined]#strike[ struck]#sub[ sub]#super[ super]

```typescript
const first = 1;
  const second = 2;
```

#figure(
  [#stack(dir: ttb, spacing: 0pt)[
    #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Caption array chart]
    #v(0.2cm)
    #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
      #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
      #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
      #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[5]]
      #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[3.8]]
      #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[2.5]]
      #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[1.3]]
      #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[0]]
      #place(top + left, dx: 3.85cm, dy: 0.50cm)[
        #rect(fill: rgb("#3B82F6"), width: 5.35cm, height: 4.50cm, stroke: none, radius: 1.00pt)
      ]
      #place(top + left, dx: 6.50cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Only]]
    ]
  ]],
  caption: [String chart caption],
  supplement: [Figure],
)

Tail marker