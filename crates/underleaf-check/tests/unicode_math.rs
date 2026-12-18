//! Math with a backslash before a character outside ASCII (`$\é$`, `$\µ x$`, emoji) must be checked, never panic.

use underleaf_check::{equation_conversion_problem, latex_math_error, split_equation_tag, unknown_katex_commands, untrusted_katex_commands};

#[test]
fn backslash_before_non_ascii_never_panics() {
    let pieces = ["\\", "é", "µ", "😀", "{", "}", "x", "\\def\\a{", "\\newcommand{\\b}{", "\\\\", "\\tag{", "ß", " ", "\\left(", "\\right)", "\\begin{matrix}", "\\end{matrix}"];
    let mut seed: u64 = 7;
    for _ in 0..20_000 {
        let mut tex = String::new();
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let len = (seed >> 60) as usize + 1;
        for k in 0..len {
            let pick = ((seed >> (k * 4 % 56)) as usize + k) % pieces.len();
            tex.push_str(pieces[pick]);
        }
        for t in [tex.clone(), format!("\\{tex}"), format!("{tex}\\")] {
            let _ = latex_math_error(&t);
            let _ = untrusted_katex_commands(&t);
            let _ = unknown_katex_commands(&t);
            let _ = equation_conversion_problem(&t, true);
            let _ = equation_conversion_problem(&t, false);
            let _ = split_equation_tag(&t);
        }
    }
    for t in ["\\é", "\\µ x", "\\😀", "\\def\\a{\\é}", "\\newcommand{\\a}{\\µ}"] {
        let _ = latex_math_error(t);
        let _ = untrusted_katex_commands(t);
        let _ = equation_conversion_problem(t, true);
    }
}
