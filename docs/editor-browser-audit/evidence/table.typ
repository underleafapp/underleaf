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

Editor chaos audit

#figure(
  image("/images/img_mIHqkIUAp4voFUShlrI0W_b9e2787eba1fa6714add5754c567fa19a7d8b71d3cfb5f96222c2690ed020561.png", width: 268pt),
  caption: [Caption with \*\*bold\*\* & \$x\$#linebreak()Second line],
  supplement: [Figure],
)

\/

\/

#stack(dir: ttb, spacing: 0pt)[
  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Quarterly Results]
  #v(0.2cm)
  #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
    #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
    #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[0]]
    #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[-1.3]]
    #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[-2.5]]
    #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[-3.8]]
    #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[-5]]
    #place(top + left, dx: 3.85cm, dy: 0.50cm)[
      #rect(fill: rgb("#3B82F6"), width: 5.35cm, height: 4.50cm, stroke: none, radius: 1.00pt)
    ]
    #place(top + left, dx: 6.50cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Q1]]
  ]
]

#table(
  columns: (1fr, 1fr),
  inset: 7pt,
  stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },
  table.cell(x: 0, y: 0)[A	B	C

D	E	F

G	H	I],
  table.cell(x: 1, y: 0)[#text(fill: luma(115), size: 8pt)[Unsupported inline p]],
  table.cell(x: 0, y: 1)[#text(fill: luma(115), size: 8pt)[Unsupported inline p]],
  table.cell(x: 1, y: 1)[#text(fill: luma(115), size: 8pt)[Unsupported inline p]]
)