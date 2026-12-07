// bun crates/underleaf-document/tests/gen-bibtex.ts
import { writeFileSync } from "node:fs"
import { mergeBibliographyEntries, parseBibtex } from "../../../packages/document-core/src/bibtex"
import { serializeBibtex, serializeBibtexExact } from "../../../packages/document-core/src/bibtex-writer"
import { cleanLatex, monthNumber, normalizeDoi, normalizeName, splitNames } from "../../../packages/document-core/src/bibtex-text"
import { applyNativeDocumentOperation, generateNativeDocumentOperation } from "../../../packages/document-core/src/operations"
import { BIBTEX_CORPUS } from "../../../packages/document-core/src/bibtex-corpus.test-data"

const sources: Record<string, string> = {
  corpus: BIBTEX_CORPUS,
  empty: "",
  noise: "just text, no entries @ here @x",
  minimal: "@article{k1, title={T}, year=2020}",
  no_title: "@article{k1, year=2020, author={A, B}}",
  bad_key: "@article{bad key, title={T}}",
  duplicate_key: "@article{k, title={One}}\n@book{k, title={Two}}",
  unmapped_type: "@patent{p1, title={Widget}, year={2001}}",
  unmapped_fields: "@article{k, title={T}, isbn={123}, abstract={x}, keywords={a}}",
  unterminated: "@article{k, title={Never closed",
  unterminated_quote: "@article{k, title=\"Never closed",
  no_equals: "@article{k, title={T}, bogus, year=2020}",
  twice: "@article{k, title={First}, title={Second}}",
  macros: "@string{a = \"Alpha\"}\n@article{k, title = a # \" and \" # {Beta} # \" \" # jan, year = 2020, month = mar}",
  undefined_macro: "@article{k, title = nope, year=2020}",
  parens: "@article(k, title={T}, year={2020})",
  accents: "@article{k, title={{\\\"U}ber caf\\'e na\\\"{i}ve \\c{c}a \\v{s} \\ss{} \\o{} \\L{}}, author={M{\\\"u}ller, Hans and {\\'E}milie du Ch{\\^a}telet and Ludwig van Beethoven and others}}",
  unknown_cmd: "@article{k, title={A \\foo{bar} and \\textit{emph} and $\\alpha$ math}, author={Smith, J. \\unknown{x}}}",
  bad_year: "@article{k, title={T}, year={soon}, month={someday}}",
  year_in_date: "@article{k, title={T}, date={2021-05-03}}",
  bad_url: "@article{k, title={T}, url={ftp://x.org/a}}",
  how_url: "@misc{k, title={T}, howpublished={\\url{https://example.org/page}}, urldate={2020/1/5}}",
  how_text: "@misc{k, title={T}, howpublished={Private communication}}",
  arxiv: "@misc{k, title={T}, eprint={2101.00001}, archiveprefix={arXiv}}",
  doi: "@article{k, title={T}, doi={https://doi.org/10.1000/ABC%2Fdef.}}",
  bad_doi: "@article{k, title={T}, doi={not-a-doi}, pages={12 -- 19}, volume={1}, number={2}}",
  bad_pages: "@article{k, title={T}, pages={12 to nineteen}}",
  corporate: "@book{k, title={T}, author={{World Health Organization}}, editor={Doe, J. and Roe, R.}}",
  suffix: "@book{k, title={T}, author={Doe, Jr., John}}",
  bom: "\ufeff@article{k, title={T}}",
  long_title: "@article{k, title={" + "x".repeat(1001) + "}}",
  comment_block: "@comment{ignored { nested }}@article{k, title={T}}",
  mastersthesis: "@mastersthesis{k, title={T}, school={MIT}}",
  inbook: "@inbook{k, title={T}, booktitle={Book}, publisher={P}, edition={2nd}, note={n}}",
  unicode: "@article{k, title={日本語のタイトル}, author={山田, 太郎}}",
}
const parsed = Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, parseBibtex(source)]))
const texts = ["plain", "\\'e", "{\\\"o}", "a---b--c", "``q''", "\\emph{x} \\textbf{y}", "\\href{http://a.b}{link}", "\\foo{bar} $\\x$ \\baz", "\\{ braces \\}", "\\&\\%\\$\\#\\_", "\\TeX{} \\LaTeX \\BibTeX{}", "a~b\\ c\\,d", "\\v s \\c c \\k a \\H o \\r a", "\\i \\j \\ae \\AE \\aa", "{{Nested}} {Braces}"]
const names = ["Smith, John", "John Smith", "Ludwig van Beethoven", "van der Berg, Hendrik", "{ACME Corp}", "others", "Doe, Jr., Jane", "Jean-Pierre de la Fontaine", "M{\\\"u}ller", "", "Madonna", "A. B. C. Dee"]
const months = ["1", "01", "12", "13", "jan", "Jan.", "march", "sept", "ma", "", "foo"]
const dois = ["10.1000/x", "https://doi.org/10.1/a", "http://dx.doi.org/10.1/a%2Fb", "DOI: 10.1/a.", "10.1/%zz", "10.1/a;"]
const lists = ["A and B and C", "{A and B} and C", "A AND B", "and A", "A and"]
const text = {
  clean: texts.map((t) => ({ t, r: cleanLatex(t) })),
  names: names.map((n) => ({ n, r: normalizeName(n) })),
  months: months.map((m) => ({ m, r: monthNumber(m) ?? null })),
  dois: dois.map((d) => ({ d, r: normalizeDoi(d) })),
  lists: lists.map((l) => ({ l, r: splitNames(l) })),
}
const entries = parsed.corpus.entries
const merge = [
  { existing: entries.slice(0, 2), incoming: entries.slice(1, 4), onConflict: "skip" },
  { existing: entries.slice(0, 2), incoming: entries.slice(1, 4), onConflict: "replace" },
  { existing: [], incoming: entries.slice(0, 2), onConflict: "skip" },
].map((c) => ({ ...c, result: mergeBibliographyEntries(c.existing, c.incoming, c.onConflict as "skip" | "replace") }))
const writer = Object.fromEntries(Object.entries(parsed).map(([name, p]) => [name, { text: p.entries.length ? serializeBibtex(p.entries) : null, exact: serializeBibtexExact(p.entries) }]))
const para = { id: "p1", type: "p", children: [{ text: "x" }] }
const bib = { id: "bib", type: "bibliography", style: "apa", entries: [{ key: "old", type: "book", title: "Old" }, { key: "k1", type: "book", title: "Existing One" }], children: [{ text: "" }] }
const baseState = (content: unknown[]) => ({ title: "T", content, publishing: {}, variables: [] })
const importCases: Array<{ name: string; state: unknown; args: Record<string, unknown> }> = [
  { name: "create", state: baseState([para]), args: { bibtex: "@book{k1, title={One}}" } },
  { name: "merge skip", state: baseState([para, bib]), args: { bibtex: "@book{k1, title={One}}\n@book{k2, title={Two}}" } },
  { name: "merge replace", state: baseState([para, bib]), args: { bibtex: "@book{k1, title={One}}\n@book{k2, title={Two}}", onConflict: "replace" } },
  { name: "by id", state: baseState([bib, { ...bib, id: "bib2" }]), args: { bibtex: "@book{k9, title={Nine}}", bibliographyId: "bib2" } },
  { name: "missing id", state: baseState([para]), args: { bibtex: "@book{k9, title={Nine}}", bibliographyId: "nope" } },
  { name: "no entries", state: baseState([para]), args: { bibtex: "@article{x, year=2020}" } },
  { name: "empty", state: baseState([para]), args: { bibtex: "" } },
  { name: "bad args", state: baseState([para]), args: { bibtex: "@book{a,title={A}}", extra: 1 } },
  { name: "invalid existing", state: baseState([{ ...bib, entries: [{ key: "a" }] }]), args: { bibtex: "@book{k9, title={Nine}}" } },
  { name: "id collision", state: baseState([{ id: `bibliography-${"00000000"}`, type: "p", children: [{ text: "" }] }]), args: { bibtex: "@book{k1, title={One}}" } },
]
const imports = importCases.map((c) => {
  const generated = generateNativeDocumentOperation("importBibtex", c.args, c.state as never) as { success: boolean; operation?: unknown; diagnostics?: unknown; error?: string }
  const applied = generated.success ? applyNativeDocumentOperation(c.state as never, generated.operation as never) : null
  return { ...c, generated, applied }
})
writeFileSync(new URL("./bibtex.json", import.meta.url), JSON.stringify({ sources, parsed, text, merge, writer, imports }, null, 1))
console.log(Object.keys(sources).length, "sources;", entries.length, "corpus entries")
