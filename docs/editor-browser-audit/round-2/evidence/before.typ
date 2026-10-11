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

= #text(size: 3.75pt)[Second editor audit]

#text(size: 1.50pt)[Formatting probe: select this sentence.]

==== Heading four

===== #text(size: 18.75pt)[Heading five]

====== H#text(size: 3.75pt)[eading six]

Dates: 2026-10-06 | someday |  end.

Link: #link("https://example.com/audit")[Visit audit] after.

#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 2.5pt + rgb("#94a3b8"), rest: 0.5pt + rgb("#e2e8f0")),
  inset: (x: 10pt, y: 8pt),
  radius: (right: 4pt),
)[
  #text(fill: rgb("#64748b"))[▾ ] Toggle title
]

#pad(left: 1.5em)[Toggle child]

After toggle

#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[Video]
  #h(4pt)
  #link("http://localhost:5174/tmp/browser-audit/fixtures/file.txt")[Video caption]
]

#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[Audio]
  #h(4pt)
  #link("http://localhost:5174/tmp/browser-audit/fixtures/file.txt")[Audio caption]
]

#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[File]
  #h(4pt)
  #link("http://localhost:5174/tmp/browser-audit/fixtures/file.txt")[audit.txt]
  #text(size: 8pt, fill: luma(110))[File caption]
]

#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[Embed]
  #h(4pt)
  #link("https://example.com/audit")[Unsupported embed caption]
]

#figure(
  [#stack(dir: ttb, spacing: 0pt)[
    #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Value labels and radius]
    #v(0.2cm)
    #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
      #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
      #place(top + left, dx: 2.5cm, dy: 3.50cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
      #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[4]]
      #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[2.5]]
      #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[1]]
      #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[-0.5]]
      #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
      #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[-2]]
      #place(top + left, dx: 3.17cm, dy: 0.50cm)[
        #rect(fill: rgb("#3B82F6"), width: 2.68cm, height: 3.00cm, stroke: none, radius: 14.00pt)
        #place(top + left, dx: 0pt, dy: -10pt)[#text(size: 6pt)[4]]
      ]
      #place(top + left, dx: 4.25cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[First]]
      #place(top + left, dx: 7.67cm, dy: 3.50cm)[
        #rect(fill: rgb("#3B82F6"), width: 2.68cm, height: 1.50cm, stroke: none, radius: 14.00pt)
        #place(top + left, dx: 0pt, dy: 44.5pt)[#text(size: 6pt)[-2]]
      ]
      #place(top + left, dx: 8.75cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Second]]
    ]
  ]],
  caption: [Chart caption],
  supplement: [Figure],
)

#stack(dir: ttb, spacing: 0pt)[
  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))[Extreme chart]
  #v(0.2cm)
  #block(width: 100%, height: 6.0cm, inset: 0pt, stroke: none)[
    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, 4.5cm))]
    #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (9cm, 0pt))]
    #place(top + left, dx: 2.5cm, dy: 0.50cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 0.38cm)[#text(size: 7pt, fill: luma(140))[NaN]]
    #place(top + left, dx: 2.5cm, dy: 1.63cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 1.50cm)[#text(size: 7pt, fill: luma(140))[-Infinity]]
    #place(top + left, dx: 2.5cm, dy: 2.75cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 2.63cm)[#text(size: 7pt, fill: luma(140))[-Infinity]]
    #place(top + left, dx: 2.5cm, dy: 3.88cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 3.75cm)[#text(size: 7pt, fill: luma(140))[-Infinity]]
    #place(top + left, dx: 2.5cm, dy: 5.00cm)[#line(stroke: 0.3pt + luma(220), end: (9cm, 0pt))]
    #place(top + left, dx: 2.2cm, dy: 4.88cm)[#text(size: 7pt, fill: luma(140))[-Infinity]]
    #place(top + left, dx: 3.17cm, dy: 0.45cm)[
      #rect(fill: rgb("#3B82F6"), width: 2.68cm, height: 0.05cm, stroke: none, radius: 1.00pt)
      #place(top + left, dx: 0pt, dy: -10pt)[#text(size: 6pt)[1.7e+308]]
    ]
    #place(top + left, dx: 4.25cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Max]]
    #place(top + left, dx: 7.67cm, dy: 0.50cm)[
      #rect(fill: rgb("#3B82F6"), width: 2.68cm, height: 0.05cm, stroke: none, radius: 1.00pt)
      #place(top + left, dx: 0pt, dy: 3.4pt)[#text(size: 6pt)[-1.7e+308]]
    ]
    #place(top + left, dx: 8.75cm, dy: 5.30cm)[#text(size: 7pt, fill: luma(120))[Min]]
  ]
]

```js
 sample = 42;
```

Preserved   spaces	and tab

#align(center)[
  #block[
    #set par(leading: 1.5em)
    Centered paragraph
  ]
]

#block[
  #set text(font: "Caveat")
  #text(size: 18pt)[Font probe]
]

#pad(left: 3em)[Indent probe]

== End of audit

Final paragraph

#context { let pic = image("/images/img_3aab1864-9c1f-4282-bbc5-99ff33f1a8d5_2fd98af4be53b853fd3094bcbb15550937ff708f275105967bccb253f33a1d3f.png", width: 100%); if measure(pic).height > 242mm { image("/images/img_3aab1864-9c1f-4282-bbc5-99ff33f1a8d5_2fd98af4be53b853fd3094bcbb15550937ff708f275105967bccb253f33a1d3f.png", width: 100%, height: 242mm, fit: "contain") } else { pic } }