import { describe, expect, it } from "vitest"
import { parseBibtex } from "./bibtex"
import { BIBTEX_CORPUS, BIBTEX_CORPUS_KEYS } from "./bibtex-corpus.test-data"
import { BIBLIOGRAPHY_ENTRY_SCHEMA, CITATION_KEY_SCHEMA } from "./references"

const one = (source: string) => parseBibtex(source)
const only = (source: string) => one(source).entries[0]

describe("BibTeX corpus", () => {
  const { entries, diagnostics } = parseBibtex(BIBTEX_CORPUS)
  const byKey = (key: string) => entries.find((entry) => entry.key === key)

  it("round-trips every key exactly and in order, and every entry is schema-valid", () => {
    expect(entries.map((entry) => entry.key)).toEqual([...BIBTEX_CORPUS_KEYS])
    expect(entries).toHaveLength(30)
    for (const entry of entries) expect(BIBLIOGRAPHY_ENTRY_SCHEMA.safeParse(entry).success, entry.key).toBe(true)
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([])
  })

  it("maps an ACM-style inproceedings with a macro venue and a Polish letter", () => {
    expect(byKey("vaswani2017attention")).toEqual({
      key: "vaswani2017attention", type: "inproceedings", title: "Attention is All you Need",
      authors: ["Vaswani, Ashish", "Shazeer, Noam", "Parmar, Niki", "Uszkoreit, Jakob", "Jones, Llion", "Gomez, Aidan N.", "Kaiser, Łukasz", "Polosukhin, Illia"],
      year: 2017, venue: "Advances in Neural Information Processing Systems", volume: "30", publisher: "Curran Associates, Inc.",
      url: "https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf",
    })
  })

  it("maps a journal article with month macro, page range and DOI", () => {
    expect(byKey("Hochreiter1997")).toEqual({
      key: "Hochreiter1997", type: "article", title: "Long Short-Term Memory",
      authors: ["Hochreiter, Sepp", "Schmidhuber, Jürgen"], year: 1997, month: 11,
      venue: "Neural Computation", volume: "9", issue: "8", pages: "1735-1780", doi: "10.1162/neco.1997.9.8.1735",
    })
  })

  it("strips protective braces, converts \\TeX and normalizes Given Family names", () => {
    expect(byKey("devlin2019bert")).toMatchObject({ title: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding", authors: ["Devlin, Jacob", "Chang, Ming-Wei", "Lee, Kenton", "Toutanova, Kristina"] })
    expect(byKey("knuth1984texbook")).toMatchObject({ title: "The TeXbook", authors: ["Knuth, Donald E."], year: 1984, edition: "15th" })
    expect(byKey("lamport1994latex")?.title).toBe("LaTeX: A Document Preparation System")
  })

  it("maps chapters, theses, reports, web and unpublished types", () => {
    expect(byKey("goodfellow2016deep")).toMatchObject({ type: "chapter", venue: "Deep Learning", editors: ["Dietterich, Thomas"], pages: "224-270" })
    expect(byKey("hamilton1999handbook")?.type).toBe("chapter")
    expect(byKey("ng2004thesis")).toMatchObject({ type: "thesis", institution: "Stanford University", title: "Feature selection, L1 vs. L2 regularization, and rotational invariance" })
    expect(byKey("muller2011masters")).toMatchObject({ type: "thesis", authors: ["Müller, Hans-Peter"], institution: "Technische Universität München" })
    expect(byKey("lecun1998gradient")).toMatchObject({ type: "report", issue: "TR-98-17", institution: "AT&T Bell Laboratories" })
    expect(byKey("pytorch2023docs")).toEqual({ key: "pytorch2023docs", type: "web", title: "PyTorch 2.1 Documentation", authors: ["PyTorch Contributors"], year: 2023, url: "https://pytorch.org/docs/2.1/", accessed: "2023-10-12" })
    expect(byKey("w3c2021html")).toMatchObject({ type: "web", institution: "WHATWG" })
    expect(byKey("rust2022book")).toMatchObject({ type: "web", url: "https://doc.rust-lang.org/book/" })
    expect(byKey("doe2024draft")).toMatchObject({ type: "misc", note: "Manuscript in preparation" })
  })

  it("keeps corporate authors whole and skips 'others' with a warning", () => {
    expect(byKey("who2021report")).toMatchObject({ authors: ["World Health Organization"], month: 5, year: 2022 })
    expect(byKey("brown2020language")?.authors).toEqual(["Brown, Tom B.", "Mann, Benjamin", "Ryder, Nick"])
    expect(diagnostics).toContainEqual(expect.objectContaining({ key: "brown2020language", severity: "warning", message: expect.stringContaining("others") }))
    expect(byKey("brown2020language")?.url).toBe("https://arxiv.org/abs/2005.14165")
    expect(byKey("google2019scholar")?.authors).toHaveLength(10)
  })

  it("normalizes DOIs given as URLs or with a doi: prefix and drops the unsupported page style", () => {
    expect(byKey("knuth1974structured")?.doi).toBe("10.1145/356635.356640")
    expect(byKey("Amershi2019")).toMatchObject({ doi: "10.1145/3290605.3300233", pages: "1-13" })
    expect(byKey("lee2018ml")?.pages).toBeUndefined()
    expect(diagnostics).toContainEqual(expect.objectContaining({ key: "lee2018ml", code: "bibtex-invalid-field", message: expect.stringContaining("pages") }))
  })

  it("converts accents, specials, escapes and dashes", () => {
    expect(byKey("ssrn:2020.beta-test")).toMatchObject({
      title: "Price $ Effects: 20% of Nordic Markets – a Study on Tax_Policy",
      authors: ["Eriksson, Sven", "Østergaard, Søren", "Björk, Björn", "Sånchez, Álvaro"], month: 3,
    })
    expect(byKey("ieee2020sensor")?.authors).toEqual(["Zhang, Wei", "García, María", "Dvořák, Antonín"])
    expect(byKey("curie1898radium")?.authors).toContain("Bémont, Gustave")
    expect(byKey("curie1898radium")?.venue).toBe("Comptes Rendus de l'Académie des Sciences")
  })

  it("splits von-particles and suffixes", () => {
    expect(byKey("vonneumann1945first")?.authors).toEqual(["von Neumann, John", "van Beethoven, Ludwig", "van Gogh Jr., Vincent", "de la Cruz, Juan"])
  })

  it("reports every unmapped field as a warning on its entry instead of dropping it silently", () => {
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "bibtex-unmapped-field", severity: "warning", key: "Amershi2019", message: expect.stringMatching(/isbn.*address.*numpages.*keywords.*location.*series/) }))
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "bibtex-unmapped-field", key: "devlin2019bert", message: expect.stringContaining("biburl") }))
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "bibtex-latex-command", key: "unknownlatex" }))
    expect(byKey("unknownlatex")?.title).toBe("Spectral \\foo{graph} theory")
  })
})

describe("BibTeX syntax", () => {
  it("handles quotes, parenthesised entries, concatenation and macros case-insensitively", () => {
    const result = one('@STRING{Pub = "Wiley"}\n@Book(k1,\n  Title = "A " # "{Quoted} Title",\n  PUBLISHER = pub # " & Sons",\n  year = 2001,\n)')
    expect(result.entries).toEqual([{ key: "k1", type: "book", title: "A Quoted Title", year: 2001, publisher: "Wiley & Sons" }])
    expect(result.diagnostics).toEqual([])
  })

  it("keeps a quote inside braces and nested braces intact", () => {
    expect(only('@misc{k, title = {A "quoted" {nested {deep}} word}}')?.title).toBe('A "quoted" nested deep word')
    expect(only('@misc{k, title = "He said {\\"o} here"}')?.title).toBe("He said ö here")
  })

  it("maps month names, abbreviations and numbers", () => {
    const months = (value: string) => only(`@misc{k, title = {t}, month = ${value}}`)?.month
    expect([months("mar"), months("{December}"), months('"sep"'), months("7"), months("{02}")]).toEqual([3, 12, 9, 7, 2])
    expect(months("{Mar--Apr}")).toBeUndefined()
  })

  it("accepts the lowercase and uppercase forms of every supported type", () => {
    const type = (name: string) => only(`@${name}{k, title = {t}}`)?.type
    expect(["article", "INPROCEEDINGS", "conference", "book", "incollection", "inbook", "phdthesis", "mastersthesis", "techreport", "misc", "online", "electronic", "www", "unpublished"].map(type))
      .toEqual(["article", "inproceedings", "inproceedings", "book", "chapter", "chapter", "thesis", "thesis", "report", "misc", "web", "web", "web", "misc"])
  })

  it("imports unknown entry types as misc with a warning", () => {
    const result = one("@manual{k, title = {Manual}}")
    expect(result.entries[0]?.type).toBe("misc")
    expect(result.diagnostics[0]).toMatchObject({ severity: "warning", message: expect.stringContaining("@manual") })
  })

  it("accepts only http(s) URLs and extracts \\url{}", () => {
    expect(only("@misc{k, title = {t}, url = {\\url{https://a.example/x_y}}}")?.url).toBe("https://a.example/x_y")
    const result = one("@misc{k, title = {t}, url = {ftp://a.example}}")
    expect(result.entries[0]?.url).toBeUndefined()
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ key: "k", code: "bibtex-invalid-field" }))
  })

  it("normalizes DOI prefixes", () => {
    for (const doi of ["https://doi.org/10.1000/xyz123", "http://dx.doi.org/10.1000/xyz123", "doi:10.1000/xyz123", "DOI: 10.1000/xyz123"]) {
      expect(only(`@misc{k, title = {t}, doi = {${doi}}}`)?.doi, doi).toBe("10.1000/xyz123")
    }
  })

  it("passes inline math through and reports no unknown command for it", () => {
    const result = one("@misc{k, title = {On $\\alpha$ and $x_i$}}")
    expect(result.entries[0]?.title).toBe("On $\\alpha$ and $x_i$")
    expect(result.diagnostics).toEqual([])
  })

  it("converts the documented accent and escape set", () => {
    const title = (value: string) => only(`@misc{k, title = {${value}}}`)?.title
    expect(title('{\\"o}\\\'e \\`a \\^o \\~n \\c{c} \\v{s} \\ss{} \\o{} \\aa{} \\& \\% \\$ \\_ -- ---')).toBe("öé à ô ñ ç š ß ø å & % $ _ – —")
    expect(title("\\'{\\i} \\c c \\H{o} \\k{a} \\u{g} {\\L}\\'od{\\'z}")).toBe("í ç ő ą ğ Łódź")
  })
})

describe("malformed BibTeX never throws", () => {
  const cases: Record<string, string> = {
    empty: "",
    "only text": "no entries here, email me@example.com",
    "stray at": "@ @@ @{ @article",
    "unclosed brace": "@article{k, title = {never closed",
    "unterminated quote": '@article{k, title = "never closed}',
    "no equals": "@article{k, title {x}, year = 2020}",
    "no value": "@article{k, title = }",
    "undefined macro": "@article{k, title = missing}",
    "deep nesting": `@misc{k, title = ${"{".repeat(5000)}x${"}".repeat(5000)}}`,
    "binary": "\u0000\u0001@@\u0002{{{}}}",
    "bad char escapes": "@misc{k, title = {\\\\\\{\\}\\c}}",
  }
  for (const [name, source] of Object.entries(cases)) {
    it(name, () => {
      const result = parseBibtex(source)
      expect(Array.isArray(result.entries)).toBe(true)
      expect(Array.isArray(result.diagnostics)).toBe(true)
      for (const entry of result.entries) expect(BIBLIOGRAPHY_ENTRY_SCHEMA.safeParse(entry).success).toBe(true)
    })
  }

  it("reports syntax errors and keeps entries parsed before them", () => {
    const result = one("@book{good, title = {Good}}\n@article{bad, title = {open")
    expect(result.entries.map((entry) => entry.key)).toEqual(["good"])
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", key: "bad", code: "bibtex-syntax" }))
  })

  it("reports invalid keys, missing titles and duplicate keys", () => {
    const result = one("@book{bad~key, title = {Tilde}}\n@book{nokey}\n@book{dup, title = {First}}\n@book{dup, title = {Second}}\n@misc{notitle, year = 2000}")
    expect(result.entries).toEqual([{ key: "dup", type: "book", title: "First" }])
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "error", key: "bad~key", message: expect.stringContaining("invalid") }),
      expect.objectContaining({ severity: "error", key: "notitle", message: expect.stringContaining("no title") }),
      expect.objectContaining({ code: "bibtex-duplicate-key", key: "dup" }),
    ]))
  })

  it("imports real-world keys: leading digits, slashes, plus and apostrophes", () => {
    const keys = ["10.1145/3290605.3300233", "2020smith", "a+b", "o'neil", "doi:10.1000/x(y)[z]", "x".repeat(128)]
    const result = one(keys.map((key) => `@book{${key}, title = {T}}`).join("\n"))
    expect(result.entries.map((entry) => entry.key)).toEqual(keys)
    expect(result.diagnostics).toEqual([])
  })

  it("keeps keys that BibTeX or Typst cannot carry out of the schema", () => {
    for (const key of ["", "a b", "a,b", "a{b", "a}b", 'a"b', "a#b", "a%b", "a~b", "a\\b", "é", "a\u0000b", "a\u2028b", "x".repeat(129)]) {
      expect(CITATION_KEY_SCHEMA.safeParse(key).success, JSON.stringify(key)).toBe(false)
    }
  })

  it("never throws or hangs on hostile input and always explains what it skipped", () => {
    const hostile: Record<string, string> = {
      unterminated: "@article{k, title = {abc",
      nested: `@article{k, title = ${"{".repeat(10_000)}x${"}".repeat(10_000)}}`,
      unbalancedNested: `@article{k, title = ${"{".repeat(10_000)}x`,
      atSigns: "@".repeat(1_000_000),
      openers: "@a{".repeat(100_000),
      nul: "@article{k\u0000, title = {a\u0000b}}",
      selfReferencingString: "@string{a = a # a}\n@article{k, title = a}",
      hugeField: `@article{k, title = {${"x".repeat(2_000_000)}}}`,
      manyDuplicates: "@article{k, title = {x}}\n".repeat(20_000),
    }
    for (const [name, source] of Object.entries(hostile)) {
      const result = parseBibtex(source)
      if (name !== "atSigns") expect(result.entries.length + result.diagnostics.length, name).toBeGreaterThan(0)
    }
    expect(parseBibtex(hostile.nested!).entries).toHaveLength(1)
  })

  it("bounds @string expansion that doubles per definition", () => {
    const chain = Array.from({ length: 40 }, (_, index) => `@string{m${index + 1} = m${index} # m${index}}`).join("\n")
    const result = parseBibtex(`@string{m0 = "${"x".repeat(50)}"}\n${chain}\n@article{k, title = m40}`)
    expect(result.entries).toEqual([])
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes("cut short"))).toBe(true)
  })

  it("drops an invalid optional field without losing the entry", () => {
    const result = one(`@book{k, title = {T}, publisher = {${"x".repeat(400)}}, year = {n.d.}}`)
    expect(result.entries).toEqual([{ key: "k", type: "book", title: "T" }])
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === "bibtex-invalid-field")).toHaveLength(2)
  })

  it("is deterministic", () => {
    expect(parseBibtex(BIBTEX_CORPUS)).toEqual(parseBibtex(BIBTEX_CORPUS))
  })
})
