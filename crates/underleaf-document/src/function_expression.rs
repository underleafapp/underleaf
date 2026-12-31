//! The graph block's expression language: `sin(x)`,
//! `x^2 - 3x + 2`, `2e^(-x/4)cos(3x)`, `|x|`, `y = ln(x)`. It parses to a small
//! tree; nothing is evaluated by an interpreter of arbitrary code.

use std::f64::consts::{E, PI};

const MAX_SOURCE_LENGTH: usize = 500;
const MAX_DEPTH: usize = 64;

#[derive(Debug, Clone, Copy)]
enum Func {
    Sin, Cos, Tan, Sec, Csc, Cot, Asin, Acos, Atan, Sinh, Cosh, Tanh, Exp, Ln, Log10, Log2, Sqrt, Cbrt, Abs, Floor, Ceil, Round, Sign, Min, Max, Pow, Mod,
}

impl Func {
    fn apply(self, a: &[f64]) -> f64 {
        let x = a[0];
        match self {
            Func::Sin => x.sin(),
            Func::Cos => x.cos(),
            Func::Tan => x.tan(),
            Func::Sec => 1.0 / x.cos(),
            Func::Csc => 1.0 / x.sin(),
            Func::Cot => 1.0 / x.tan(),
            Func::Asin => x.asin(),
            Func::Acos => x.acos(),
            Func::Atan => x.atan(),
            Func::Sinh => x.sinh(),
            Func::Cosh => x.cosh(),
            Func::Tanh => x.tanh(),
            Func::Exp => x.exp(),
            Func::Ln => x.ln(),
            Func::Log10 => x.log10(),
            Func::Log2 => x.log2(),
            Func::Sqrt => x.sqrt(),
            Func::Cbrt => x.cbrt(),
            Func::Abs => x.abs(),
            Func::Floor => x.floor(),
            Func::Ceil => x.ceil(),
            Func::Round => js_round(x),
            Func::Sign => if x.is_nan() || x == 0.0 { x } else { x.signum() },
            Func::Min => a.iter().copied().fold(f64::INFINITY, |m, v| if v.is_nan() || m.is_nan() { f64::NAN } else { m.min(v) }),
            Func::Max => a.iter().copied().fold(f64::NEG_INFINITY, |m, v| if v.is_nan() || m.is_nan() { f64::NAN } else { m.max(v) }),
            Func::Pow => js_pow(a[0], a[1]),
            Func::Mod => ((a[0] % a[1]) + a[1]) % a[1],
        }
    }
}

fn js_pow(base: f64, exponent: f64) -> f64 {
    if exponent.is_nan() || (base.abs() == 1.0 && exponent.is_infinite()) { f64::NAN } else { base.powf(exponent) }
}

fn js_round(x: f64) -> f64 {
    if (-0.5..0.0).contains(&x) {
        return -0.0;
    }
    let floor = x.floor();
    if x - floor >= 0.5 { floor + 1.0 } else { floor }
}

/// Name, function, min and max argument counts; longest names are matched first.
const FUNCTIONS: &[(&str, Func, usize, usize)] = &[
    ("sin", Func::Sin, 1, 1), ("cos", Func::Cos, 1, 1), ("tan", Func::Tan, 1, 1), ("sec", Func::Sec, 1, 1), ("csc", Func::Csc, 1, 1), ("cot", Func::Cot, 1, 1),
    ("asin", Func::Asin, 1, 1), ("acos", Func::Acos, 1, 1), ("atan", Func::Atan, 1, 1), ("arcsin", Func::Asin, 1, 1), ("arccos", Func::Acos, 1, 1), ("arctan", Func::Atan, 1, 1),
    ("sinh", Func::Sinh, 1, 1), ("cosh", Func::Cosh, 1, 1), ("tanh", Func::Tanh, 1, 1), ("exp", Func::Exp, 1, 1), ("ln", Func::Ln, 1, 1), ("log", Func::Log10, 1, 1),
    ("log10", Func::Log10, 1, 1), ("log2", Func::Log2, 1, 1), ("sqrt", Func::Sqrt, 1, 1), ("cbrt", Func::Cbrt, 1, 1), ("abs", Func::Abs, 1, 1),
    ("floor", Func::Floor, 1, 1), ("ceil", Func::Ceil, 1, 1), ("round", Func::Round, 1, 1), ("sign", Func::Sign, 1, 1),
    ("min", Func::Min, 1, 8), ("max", Func::Max, 1, 8), ("pow", Func::Pow, 2, 2), ("mod", Func::Mod, 2, 2),
];
const CONSTANTS: &[(&str, f64)] = &[("pi", PI), ("π", PI), ("tau", 2.0 * PI), ("e", E)];

fn names() -> Vec<&'static str> {
    let mut names: Vec<&'static str> = FUNCTIONS.iter().map(|f| f.0).chain(CONSTANTS.iter().map(|c| c.0)).chain(["x"]).collect();
    names.sort_by_key(|n| std::cmp::Reverse(n.encode_utf16().count()));
    names
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Name(&'static str),
    Op(char),
}

fn tokenize(source: &str) -> Result<Vec<Token>, String> {
    let names = names();
    let chars: Vec<char> = source.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() || c == '\u{feff}' {
            i += 1;
            continue;
        }
        if let Some(len) = number_len(&chars[i..]) {
            let text: String = chars[i..i + len].iter().collect();
            tokens.push(Token::Number(text.parse::<f64>().unwrap_or(f64::NAN)));
            i += len;
            continue;
        }
        if c == '*' && chars.get(i + 1) == Some(&'*') {
            tokens.push(Token::Op('^'));
            i += 2;
            continue;
        }
        let op = match c {
            '+' | '-' | '*' | '/' | '^' | '(' | ')' | ',' | '|' => Some(c),
            '·' | '×' => Some('*'),
            '−' => Some('-'),
            '÷' => Some('/'),
            _ => None,
        };
        if let Some(op) = op {
            tokens.push(Token::Op(op));
            i += 1;
            continue;
        }
        if c.is_ascii_alphabetic() || c == 'π' {
            let rest: String = chars[i..].iter().collect::<String>().to_lowercase();
            if let Some(name) = names.iter().find(|n| rest.starts_with(**n)) {
                tokens.push(Token::Name(name));
                i += name.chars().count();
                continue;
            }
            let word: String = chars[i..].iter().take_while(|c| c.is_ascii_alphabetic()).collect();
            let word = if word.is_empty() { c.to_string() } else { word };
            return Err(format!("Unknown name “{word}”. Use x as the variable."));
        }
        return Err(format!("Unexpected “{c}”."));
    }
    Ok(tokens)
}

/// Length of `^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?` at the start of `s`.
fn number_len(s: &[char]) -> Option<usize> {
    let digits = |from: usize| s[from..].iter().take_while(|c| c.is_ascii_digit()).count();
    let mut n;
    if s.first().is_some_and(|c| c.is_ascii_digit()) {
        n = digits(0);
        if s.get(n) == Some(&'.') {
            n += 1;
            n += digits(n);
        }
    } else if s.first() == Some(&'.') && digits(1) > 0 {
        n = 1 + digits(1);
    } else {
        return None;
    }
    if matches!(s.get(n), Some('e' | 'E')) {
        let mut m = n + 1;
        if matches!(s.get(m), Some('+' | '-')) {
            m += 1;
        }
        let d = digits(m.min(s.len()));
        if d > 0 {
            n = m + d;
        }
    }
    Some(n)
}

#[derive(Debug, Clone)]
enum Node {
    Const(f64),
    X,
    Neg(Box<Node>),
    Bin(char, Box<Node>, Box<Node>),
    Abs(Box<Node>),
    Call(Func, Vec<Node>),
}

impl Node {
    fn eval(&self, x: f64) -> f64 {
        match self {
            Node::Const(v) => *v,
            Node::X => x,
            Node::Neg(n) => -n.eval(x),
            Node::Abs(n) => n.eval(x).abs(),
            Node::Bin(op, a, b) => {
                let (a, b) = (a.eval(x), b.eval(x));
                match op {
                    '+' => a + b,
                    '-' => a - b,
                    '*' => a * b,
                    '/' => a / b,
                    _ => js_pow(a, b),
                }
            }
            Node::Call(f, args) => f.apply(&args.iter().map(|a| a.eval(x)).collect::<Vec<_>>()),
        }
    }
}

struct Parser {
    tokens: Vec<Token>,
    index: usize,
    depth: usize,
    abs_depth: usize,
}

type R = Result<Node, String>;

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.index)
    }
    fn is_op(&self, op: char) -> bool {
        self.peek() == Some(&Token::Op(op))
    }
    fn expect(&mut self, op: char) -> Result<(), String> {
        if !self.is_op(op) {
            return Err(if op == ')' { "Missing “)”.".into() } else { format!("Expected “{op}”.") });
        }
        self.index += 1;
        Ok(())
    }
    fn nested(&mut self, read: impl FnOnce(&mut Self) -> R) -> R {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            self.depth -= 1;
            return Err("The expression is nested too deeply.".into());
        }
        let result = read(self);
        self.depth -= 1;
        result
    }
    fn parse(&mut self) -> R {
        if self.tokens.is_empty() {
            return Err("Enter a function of x, such as sin(x).".into());
        }
        let node = self.sum()?;
        if let Some(extra) = self.peek() {
            return Err(match extra {
                Token::Op(')') => "Unmatched “)”.".into(),
                other => format!("Unexpected “{}”.", token_text(other)),
            });
        }
        Ok(node)
    }
    fn sum(&mut self) -> R {
        let mut left = self.term()?;
        while self.is_op('+') || self.is_op('-') {
            let Token::Op(op) = self.tokens[self.index].clone() else { unreachable!() };
            self.index += 1;
            let right = self.term()?;
            left = Node::Bin(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }
    fn starts_implicit_factor(&self) -> bool {
        match self.peek() {
            None => false,
            Some(Token::Op(c)) => *c == '(' || (*c == '|' && self.abs_depth == 0),
            Some(_) => true,
        }
    }
    fn term(&mut self) -> R {
        let mut left = self.unary()?;
        loop {
            if self.is_op('*') || self.is_op('/') {
                let Token::Op(op) = self.tokens[self.index].clone() else { unreachable!() };
                self.index += 1;
                let right = self.unary()?;
                left = Node::Bin(op, Box::new(left), Box::new(right));
            } else if self.starts_implicit_factor() {
                let right = self.power()?;
                left = Node::Bin('*', Box::new(left), Box::new(right));
            } else {
                return Ok(left);
            }
        }
    }
    fn unary(&mut self) -> R {
        if self.is_op('-') {
            self.index += 1;
            let inner = self.nested(Self::unary)?;
            return Ok(Node::Neg(Box::new(inner)));
        }
        if self.is_op('+') {
            self.index += 1;
            return self.nested(Self::unary);
        }
        self.power()
    }
    fn power(&mut self) -> R {
        let base = self.primary()?;
        if !self.is_op('^') {
            return Ok(base);
        }
        self.index += 1;
        let exponent = self.nested(Self::unary)?;
        Ok(Node::Bin('^', Box::new(base), Box::new(exponent)))
    }
    fn primary(&mut self) -> R {
        let Some(token) = self.peek().cloned() else { return Err("The expression ends too early.".into()) };
        match token {
            Token::Number(v) => {
                self.index += 1;
                Ok(Node::Const(v))
            }
            Token::Name(name) => {
                self.index += 1;
                if name == "x" {
                    return Ok(Node::X);
                }
                if let Some((_, value)) = CONSTANTS.iter().find(|c| c.0 == name) {
                    return Ok(Node::Const(*value));
                }
                self.call(name)
            }
            Token::Op('(') => {
                self.index += 1;
                let inner = self.nested(Self::sum)?;
                self.expect(')')?;
                Ok(inner)
            }
            Token::Op('|') => {
                self.index += 1;
                self.abs_depth += 1;
                let inner = self.nested(Self::sum);
                self.abs_depth -= 1;
                let inner = inner?;
                self.expect('|')?;
                Ok(Node::Abs(Box::new(inner)))
            }
            Token::Op(c) => {
                if c == ')' && self.index > 0 && self.tokens[self.index - 1] == Token::Op('(') {
                    return Err("Empty parentheses.".into());
                }
                Err(if c == ')' { "Unmatched “)”.".into() } else { format!("Unexpected “{c}”.") })
            }
        }
    }
    fn call(&mut self, name: &str) -> R {
        let Some(&(_, func, min, max)) = FUNCTIONS.iter().find(|f| f.0 == name) else { return Err(format!("Unknown name “{name}”.")) };
        if !self.is_op('(') {
            if min > 1 {
                return Err(format!("{name} needs parentheses: {name}(a, b)."));
            }
            let arg = self.nested(Self::power)?;
            return Ok(Node::Call(func, vec![arg]));
        }
        self.index += 1;
        let mut args = vec![self.nested(Self::sum)?];
        while self.is_op(',') {
            self.index += 1;
            args.push(self.nested(Self::sum)?);
        }
        self.expect(')')?;
        if args.len() < min || args.len() > max {
            return Err(if min == max { format!("{name} takes {min} argument{}.", if min == 1 { "" } else { "s" }) } else { format!("{name} takes {min} to {max} arguments.") });
        }
        Ok(Node::Call(func, args))
    }
}

fn token_text(token: &Token) -> String {
    match token {
        Token::Op(c) => c.to_string(),
        Token::Name(n) => (*n).to_string(),
        Token::Number(v) => v.to_string(),
    }
}

/// Drops a leading `y =`, `f(x) =` or `g(x)=`.
pub fn strip_function_prefix(source: &str) -> String {
    let s = source.trim_start();
    let rest = s.strip_prefix(['y', 'Y']).filter(|r| r.trim_start().starts_with('=')).or_else(|| {
        let mut chars = s.chars();
        chars.next().filter(char::is_ascii_alphabetic)?;
        let after = chars.as_str().trim_start().strip_prefix('(')?.trim_start();
        let after = after.strip_prefix(['x', 'X'])?.trim_start().strip_prefix(')')?;
        after.trim_start().starts_with('=').then_some(after)
    });
    match rest {
        Some(r) => r.trim_start().strip_prefix('=').unwrap_or(r).trim().to_string(),
        None => crate::js::js_trim(s).to_string(),
    }
}

/// A compiled expression; call [`Compiled::eval`] for y at x.
pub struct Compiled(Node);

impl Compiled {
    pub fn eval(&self, x: f64) -> f64 {
        self.0.eval(x)
    }
}

pub fn compile_expression(source: &str) -> Result<Compiled, String> {
    if source.encode_utf16().count() > MAX_SOURCE_LENGTH {
        return Err(format!("Keep the function under {MAX_SOURCE_LENGTH} characters."));
    }
    let tokens = tokenize(&strip_function_prefix(source))?;
    let mut parser = Parser { tokens, index: 0, depth: 0, abs_depth: 0 };
    parser.parse().map(Compiled)
}
