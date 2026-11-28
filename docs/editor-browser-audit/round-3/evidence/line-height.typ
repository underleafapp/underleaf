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

#block[
  #set par(leading: 1em)
  First baseline#linebreak()Second baseline#linebreak()Third baseline
]

#block[
  #set par(leading: 2em)
  Fourth baseline#linebreak()Fifth baseline#linebreak()Sixth baseline
]