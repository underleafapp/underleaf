//! A small, safe math-expression compiler for the graph block: the same grammar as
//! `packages/document-core/src/function-expression.ts` (`sin(x)`, `2x`, `|x|`, `y = ln(x)`).
//! It compiles to a tree; nothing is evaluated as code.

use crate::jsnum::{round, utf16_len};

const MAX_SOURCE_LENGTH: usize = 500;
const MAX_DEPTH: usize = 64;

type Func = fn(&[f64]) -> f64;

fn js_pow(a: f64, b: f64) -> f64 {
    if b.is_nan() || (a.abs() == 1.0 && b.is_infinite()) {
        return f64::NAN;
    }
    a.powf(b)
}

fn js_min(a: &[f64]) -> f64 {
    a.iter().fold(f64::INFINITY, |m, v| if m.is_nan() || v.is_nan() { f64::NAN } else { m.min(*v) })
}

fn js_max(a: &[f64]) -> f64 {
    a.iter().fold(f64::NEG_INFINITY, |m, v| if m.is_nan() || v.is_nan() { f64::NAN } else { m.max(*v) })
}

fn sign(v: f64) -> f64 {
    if v.is_nan() || v == 0.0 { v } else { v.signum() }
}

/// Functions by name with their argument counts (min, max).
const FUNCTIONS: &[(&str, Func, usize, usize)] = &[
    ("sin", |a| a[0].sin(), 1, 1),
    ("cos", |a| a[0].cos(), 1, 1),
    ("tan", |a| a[0].tan(), 1, 1),
    ("sec", |a| 1.0 / a[0].cos(), 1, 1),
    ("csc", |a| 1.0 / a[0].sin(), 1, 1),
    ("cot", |a| 1.0 / a[0].tan(), 1, 1),
    ("asin", |a| a[0].asin(), 1, 1),
    ("acos", |a| a[0].acos(), 1, 1),
    ("atan", |a| a[0].atan(), 1, 1),
    ("arcsin", |a| a[0].asin(), 1, 1),
    ("arccos", |a| a[0].acos(), 1, 1),
    ("arctan", |a| a[0].atan(), 1, 1),
    ("sinh", |a| a[0].sinh(), 1, 1),
    ("cosh", |a| a[0].cosh(), 1, 1),
    ("tanh", |a| a[0].tanh(), 1, 1),
    ("exp", |a| a[0].exp(), 1, 1),
    ("ln", |a| a[0].ln(), 1, 1),
    ("log", |a| a[0].log10(), 1, 1),
    ("log10", |a| a[0].log10(), 1, 1),
    ("log2", |a| a[0].log2(), 1, 1),
    ("sqrt", |a| a[0].sqrt(), 1, 1),
    ("cbrt", |a| a[0].cbrt(), 1, 1),
    ("abs", |a| a[0].abs(), 1, 1),
    ("floor", |a| a[0].floor(), 1, 1),
    ("ceil", |a| a[0].ceil(), 1, 1),
    ("round", |a| round(a[0]), 1, 1),
    ("sign", |a| sign(a[0]), 1, 1),
    ("min", js_min, 1, 8),
    ("max", js_max, 1, 8),
    ("pow", |a| js_pow(a[0], a[1]), 2, 2),
    ("mod", |a| ((a[0] % a[1]) + a[1]) % a[1], 2, 2),
];

const CONSTANTS: &[(&str, f64)] = &[("pi", std::f64::consts::PI), ("π", std::f64::consts::PI), ("tau", 2.0 * std::f64::consts::PI), ("e", std::f64::consts::E)];

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Number(f64),
    Name(String),
    Op(char),
}

enum Node {
    Num(f64),
    X,
    Neg(Box<Node>),
    Add(Box<Node>, Box<Node>),
    Sub(Box<Node>, Box<Node>),
    Mul(Box<Node>, Box<Node>),
    Div(Box<Node>, Box<Node>),
    Pow(Box<Node>, Box<Node>),
    Abs(Box<Node>),
    Call(Func, Vec<Node>),
}

impl Node {
    fn eval(&self, x: f64) -> f64 {
        match self {
            Node::Num(v) => *v,
            Node::X => x,
            Node::Neg(a) => -a.eval(x),
            Node::Add(a, b) => a.eval(x) + b.eval(x),
            Node::Sub(a, b) => a.eval(x) - b.eval(x),
            Node::Mul(a, b) => a.eval(x) * b.eval(x),
            Node::Div(a, b) => a.eval(x) / b.eval(x),
            Node::Pow(a, b) => js_pow(a.eval(x), b.eval(x)),
            Node::Abs(a) => a.eval(x).abs(),
            Node::Call(f, args) => {
                let values: Vec<f64> = args.iter().map(|a| a.eval(x)).collect();
                f(&values)
            }
        }
    }
}

pub struct Compiled(Node);

impl Compiled {
    pub fn evaluate(&self, x: f64) -> f64 {
        self.0.eval(x)
    }
}

/// Drop a leading `y =`, `f(x) =` or `g(x)=` so people can type the whole equation.
pub fn strip_function_prefix(source: &str) -> String {
    let chars: Vec<char> = source.chars().collect();
    let skip = |mut i: usize| {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        i
    };
    let start = skip(0);
    let equals = |i: usize| {
        let j = skip(i);
        (j < chars.len() && chars[j] == '=').then_some(j + 1)
    };
    let mut end = None;
    if start < chars.len() && chars[start].eq_ignore_ascii_case(&'y') {
        end = equals(start + 1);
    }
    if end.is_none() && start < chars.len() && chars[start].is_ascii_alphabetic() {
        let i = skip(start + 1);
        if i < chars.len() && chars[i] == '(' {
            let i = skip(i + 1);
            if i < chars.len() && chars[i].eq_ignore_ascii_case(&'x') {
                let i = skip(i + 1);
                if i < chars.len() && chars[i] == ')' {
                    end = equals(i + 1);
                }
            }
        }
    }
    let rest: String = chars[end.unwrap_or(0)..].iter().collect();
    rest.trim().to_string()
}

fn tokenize(source: &str) -> Result<Vec<Token>, ()> {
    let chars: Vec<char> = source.chars().collect();
    let mut tokens = vec![];
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c.is_ascii_digit() || (c == '.' && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit())) {
            let mut j = i;
            while j < chars.len() && chars[j].is_ascii_digit() {
                j += 1;
            }
            if j < chars.len() && chars[j] == '.' {
                j += 1;
                while j < chars.len() && chars[j].is_ascii_digit() {
                    j += 1;
                }
            }
            if j < chars.len() && (chars[j] == 'e' || chars[j] == 'E') {
                let mut k = j + 1;
                if k < chars.len() && (chars[k] == '+' || chars[k] == '-') {
                    k += 1;
                }
                if k < chars.len() && chars[k].is_ascii_digit() {
                    while k < chars.len() && chars[k].is_ascii_digit() {
                        k += 1;
                    }
                    j = k;
                }
            }
            let text: String = chars[i..j].iter().collect();
            tokens.push(Token::Number(text.parse::<f64>().map_err(|_| ())?));
            i = j;
            continue;
        }
        if c == '*' && chars.get(i + 1) == Some(&'*') {
            tokens.push(Token::Op('^'));
            i += 2;
            continue;
        }
        if "+-*/^(),|".contains(c) {
            tokens.push(Token::Op(c));
        } else if c == '·' || c == '×' {
            tokens.push(Token::Op('*'));
        } else if c == '−' {
            tokens.push(Token::Op('-'));
        } else if c == '÷' {
            tokens.push(Token::Op('/'));
        } else if c.is_ascii_alphabetic() || c == 'π' {
            let rest: String = chars[i..].iter().collect::<String>().to_lowercase();
            let mut best: Option<&str> = None;
            let names = FUNCTIONS.iter().map(|f| f.0).chain(CONSTANTS.iter().map(|c| c.0)).chain(std::iter::once("x"));
            for name in names {
                if rest.starts_with(name) && best.is_none_or(|b| name.chars().count() > b.chars().count()) {
                    best = Some(name);
                }
            }
            let name = best.ok_or(())?;
            tokens.push(Token::Name(name.to_string()));
            i += name.chars().count();
            continue;
        } else {
            return Err(());
        }
        i += 1;
    }
    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    index: usize,
    depth: usize,
    abs_depth: usize,
}

type Res = Result<Node, ()>;

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.index)
    }

    fn is_op(&self, c: char) -> bool {
        self.peek() == Some(&Token::Op(c))
    }

    fn expect(&mut self, c: char) -> Result<(), ()> {
        if !self.is_op(c) {
            return Err(());
        }
        self.index += 1;
        Ok(())
    }

    fn nested(&mut self, read: impl FnOnce(&mut Self) -> Res) -> Res {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err(());
        }
        let result = read(self);
        self.depth -= 1;
        result
    }

    fn parse(&mut self) -> Res {
        if self.tokens.is_empty() {
            return Err(());
        }
        let node = self.sum()?;
        if self.peek().is_some() {
            return Err(());
        }
        Ok(node)
    }

    fn sum(&mut self) -> Res {
        let mut left = self.term()?;
        while self.is_op('+') || self.is_op('-') {
            let plus = self.is_op('+');
            self.index += 1;
            let right = Box::new(self.term()?);
            left = if plus { Node::Add(Box::new(left), right) } else { Node::Sub(Box::new(left), right) };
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

    fn term(&mut self) -> Res {
        let mut left = self.unary()?;
        loop {
            if self.is_op('*') || self.is_op('/') {
                let mul = self.is_op('*');
                self.index += 1;
                let right = Box::new(self.unary()?);
                left = if mul { Node::Mul(Box::new(left), right) } else { Node::Div(Box::new(left), right) };
            } else if self.starts_implicit_factor() {
                let right = self.power()?;
                left = Node::Mul(Box::new(left), Box::new(right));
            } else {
                return Ok(left);
            }
        }
    }

    fn unary(&mut self) -> Res {
        if self.is_op('-') {
            self.index += 1;
            let inner = self.nested(|p| p.unary())?;
            return Ok(Node::Neg(Box::new(inner)));
        }
        if self.is_op('+') {
            self.index += 1;
            return self.nested(|p| p.unary());
        }
        self.power()
    }

    fn power(&mut self) -> Res {
        let base = self.primary()?;
        if !self.is_op('^') {
            return Ok(base);
        }
        self.index += 1;
        let exponent = self.nested(|p| p.unary())?;
        Ok(Node::Pow(Box::new(base), Box::new(exponent)))
    }

    fn primary(&mut self) -> Res {
        let token = self.peek().cloned().ok_or(())?;
        match token {
            Token::Number(v) => {
                self.index += 1;
                Ok(Node::Num(v))
            }
            Token::Name(name) => {
                self.index += 1;
                if name == "x" {
                    return Ok(Node::X);
                }
                if let Some((_, v)) = CONSTANTS.iter().find(|c| c.0 == name) {
                    return Ok(Node::Num(*v));
                }
                self.call(&name)
            }
            Token::Op('(') => {
                self.index += 1;
                let inner = self.nested(|p| p.sum())?;
                self.expect(')')?;
                Ok(inner)
            }
            Token::Op('|') => {
                self.index += 1;
                self.abs_depth += 1;
                let inner = self.nested(|p| p.sum());
                self.abs_depth -= 1;
                let inner = inner?;
                self.expect('|')?;
                Ok(Node::Abs(Box::new(inner)))
            }
            Token::Op(_) => Err(()),
        }
    }

    fn call(&mut self, name: &str) -> Res {
        let &(_, f, min, max) = FUNCTIONS.iter().find(|f| f.0 == name).unwrap();
        if !self.is_op('(') {
            if min > 1 {
                return Err(());
            }
            let arg = self.nested(|p| p.power())?;
            return Ok(Node::Call(f, vec![arg]));
        }
        self.index += 1;
        let mut args = vec![self.nested(|p| p.sum())?];
        while self.is_op(',') {
            self.index += 1;
            args.push(self.nested(|p| p.sum())?);
        }
        self.expect(')')?;
        if args.len() < min || args.len() > max {
            return Err(());
        }
        Ok(Node::Call(f, args))
    }
}

/// Compile an expression in x; `Err` where it cannot be read.
pub fn compile(source: &str) -> Result<Compiled, ()> {
    if utf16_len(source) > MAX_SOURCE_LENGTH {
        return Err(());
    }
    let tokens = tokenize(&strip_function_prefix(source))?;
    let mut parser = Parser { tokens, index: 0, depth: 0, abs_depth: 0 };
    parser.parse().map(Compiled)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eval(src: &str, x: f64) -> Option<f64> {
        compile(src).ok().map(|c| c.evaluate(x))
    }

    #[test]
    fn reads_the_grammar() {
        assert_eq!(eval("x^2 - 3x + 2", 3.0), Some(2.0));
        assert_eq!(eval("y = 2x", 4.0), Some(8.0));
        assert_eq!(eval("f(x)=|x|", -3.0), Some(3.0));
        assert_eq!(eval("(x+1)(x-1)", 3.0), Some(8.0));
        assert_eq!(eval("2^3^2", 0.0), Some(512.0));
        assert_eq!(eval("-x^2", 3.0), Some(-9.0));
        assert!(eval("foo(x)", 0.0).is_none());
        assert!(eval("(x", 0.0).is_none());
        assert!(eval("", 0.0).is_none());
    }
}
