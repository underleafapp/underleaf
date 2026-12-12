// Records terminal screenshot SVGs from the TypeScript drawing the Rust port is checked against:
//   bun crates/underleaf-render/tests/gen-terminals.ts
import { writeFileSync } from "node:fs"
import { renderTerminalSvg } from "../../../packages/document-export/src/terminal-svg"

const E = "\x1b"
const nodes: Record<string, unknown>[] = [
  { source: "" },
  { source: "$ ls -la\ntotal 8\ndrwxr-xr-x  3 ayush  staff   96 Dec  7 10:00 .\n-rw-r--r--  1 ayush  staff  120 Dec  7 10:00 main.py\n$ " },
  { source: "$ python main.py\nHello, world!\n", title: "ayush — zsh — 80×24" },
  { source: "ayush@mac:~/code$ cargo test\n   Compiling demo v0.1.0\n    Finished `test` profile\nroot@box:/# whoami\nroot\n# a comment line\n% echo hi\nhi\n>>> 1 + 1\n2\n❯ git status\nOn branch main", theme: "light", title: "Terminal" },
  { source: `${E}[1;32mPASS${E}[0m tests/a.test.ts\n${E}[31mFAIL${E}[39m tests/b.test.ts ${E}[2m(12 ms)${E}[22m\n${E}[4munderlined${E}[24m ${E}[3mitalic${E}[23m ${E}[7minverse${E}[27m\n${E}[44;97m blue bg ${E}[0m done` },
  { source: `${E}[38;5;208morange${E}[0m ${E}[38;5;240mgray${E}[0m ${E}[38;5;21mblue${E}[0m ${E}[48;5;196mred bg${E}[0m\n${E}[38;2;255;100;0mtruecolor${E}[0m ${E}[48;2;10;20;30m dark ${E}[0m ${E}[38;2;300;0;0mbad${E}[0m`, theme: "light" },
  { source: "\\x1b[32mwritten out\\x1b[0m and \\033[31mred\\033[0m and \\e[34mblue\\e[0m" },
  { source: `${E}[31mcarries over\nto the next line${E}[0m\nplain` },
  { source: "a\tb\tc\n\tindented\nwide: 日本語 テスト 😀\n" },
  { source: "Downloading  10%\rDownloading  55%\rDownloading 100%\ndone" },
  { source: `${E}]0;title${E}\\${E}[2Jcleared ${E}[1Kerased ${E}]8;;http://x${E}\\link${E}]8;;${E}\\ <tag> & "quote"` },
  { source: "$ echo " + "x".repeat(120) + "\nshort" },
  { source: "$ ls\nfile", chrome: "plain", title: "Plain" },
  { source: "$ ls\nfile", chrome: "none", title: "Hidden" },
  { source: "$ ls", title: "t".repeat(100), theme: "bogus", chrome: "bogus" },
  { source: `${E}[1m$ ${E}[0mbold prompt\n${E}[32m$ green prompt\n${E}[0m$HOME is not a prompt\n$` },
  { source: `${E}[999999999999m${E}[;m${E}[1;m${E}[38;5m${E}[38;2;1;2m${E}[?25lx${E}[` },
  { source: 42 },
]
export const cases = nodes.map((node) => ({ node, svg: renderTerminalSvg(node).svg }))
if (import.meta.main) {
  writeFileSync(new URL("terminals.json", import.meta.url), JSON.stringify({ cases }))
  console.log("recorded", cases.length)
}
