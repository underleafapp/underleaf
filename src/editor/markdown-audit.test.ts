import { describe, expect, it } from 'vitest'
import { createMarkdownPasteInspector, hasLikelyMarkdownRecoveryHazard as hazard, hasUnsafeMarkdownPasteSyntax as unsafe, isClearlyStructuredMarkdown as structured, normalizePastedMathArtifacts as normalize, tameRawHtml } from '@underleaf/document-export/markdown-paste-heuristics'

// Each numbered case is a separately reproducible editor regression.
describe('Markdown clipboard audit', () => {
  it('H01: accepts fenced JavaScript imports as code', () => expect(unsafe("```js\nimport React from 'react'\n```" )).toBe(false))
  it('H02: ignores code braces during MDX error recovery', () => expect(unsafe('import raw materials\n\n```js\n{\n```')).toBe(false))
  it('H03: ignores code tags during MDX error recovery', () => expect(unsafe('import raw materials\n\n`<Widget>`')).toBe(false))
  it('H04: rejects executable extension attributes', () => expect(unsafe('<callout icon={run()} />')).toBe(true))
  it('H05: rejects unknown Underleaf extensions', () => expect(unsafe('<underleaf-unknown />')).toBe(true))
  it('H06: does not classify an inline code example of a tag as structure', () => expect(structured('`<callout />`')).toBe(false))
  it('H07: ignores source paths in inline code for recovery hazards', () => expect(hazard('`<sys/wait.h>`')).toBe(false))
  it('H08: detects source paths even when an autolink is also present', () => expect(hazard('<https://example.com> <sys/wait.h>')).toBe(true))
  it('H09: keeps whitespace and punctuation before repaired boxed math', () => expect(normalize('Result (A→B\\boxed{A\\to B})')).toBe('Result ($\\boxed{A\\to B}$)'))
  it('H10: leaves indented code byte-for-byte unchanged', () => expect(normalize('    A→B\\boxed{A\\to B}')).toBe('    A→B\\boxed{A\\to B}'))
  it('H11: shorter tilde runs do not end a code fence', () => expect(normalize('~~~~\n~~~\nA→B\\boxed{A\\to B}\n~~~~')).toBe('~~~~\n~~~\nA→B\\boxed{A\\to B}\n~~~~'))
  it('H12: accepts a longer closing backtick fence before repairing prose', () => expect(normalize('```\nx\n````\n\nA→B\\boxed{A\\to B}')).toBe('```\nx\n````\n\n$\\boxed{A\\to B}$'))
  it('H13: an escaped backtick does not start inline code', () => expect(normalize('\\` A→B\\boxed{A\\to B}')).toBe('\\` $\\boxed{A\\to B}$'))
  it('H14: an unmatched backtick does not suppress math repair', () => expect(normalize('` A→B\\boxed{A\\to B}')).toBe('` $\\boxed{A\\to B}$'))
})

describe('Markdown paste inspection', () => {
  it('finds structure after unsafe markup and checks the escaped version separately', () => {
    const syntax = createMarkdownPasteInspector()
    const source = '<span>Intro</span>\n\n# Heading'
    expect(syntax.structured(source)).toBe(true)
    expect(syntax.unsafe(source)).toBe(true)
    expect(syntax.unsafe(tameRawHtml(source))).toBe(false)
    expect(syntax.unsafe(source)).toBe(true)
  })

  it('keeps indentation for safety even when structure uses trimmed text', () => {
    const syntax = createMarkdownPasteInspector()
    const source = "    import React from 'react'\n\n# Heading"
    expect(syntax.structured(source)).toBe(true)
    expect(syntax.unsafe(source)).toBe(false)
    expect(syntax.unsafe(source.trim())).toBe(true)
  })

  it('distinguishes risky source paths from executable syntax on the Markdown retry', () => {
    const syntax = createMarkdownPasteInspector()
    const source = '#include <sys/wait.h>\n\n```js\n<Widget value={\n```'
    expect(syntax.structured(source)).toBe(true)
    expect(syntax.unsafe(source)).toBe(false)
    expect(syntax.recoveryHazard(source)).toBe(true)
  })

  it('repairs adjacent annotations with multiple commands and optional spaces', () => {
    expect(normalize('A→ϵ A\\to \\epsilon, B→CB\\to \\text{C}')).toBe('$A\\to \\epsilon$, $B\\to \\text{C}$')
  })

  it('keeps whole TeX commands and groups inside repaired formulas', () => {
    expect(normalize('A→B≠A\\to B\\neq')).toBe('$A\\to B\\neq$')
    expect(normalize('A→BA\\to{B}')).toBe('$A\\to{B}$')
    expect(normalize('A→BA\\to{B')).toBe('A→BA\\to{B')
    expect(normalize('A→BCA\\to B\\,C')).toBe('$A\\to B\\,C$')
  })

  it('leaves a long unmatched prefix alone and still repairs the next formula', () => {
    const prefix = 'x'.repeat(12_000) + '\\to prose\n'
    expect(normalize(prefix + 'A→BA\\to B')).toBe(prefix + '$A\\to B$')
  })
})
