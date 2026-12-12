//! `underleaf-native --flow <dir>` (feature `shots`): the editor test. It opens a blank document
//! off screen and uses it as a person would, through GPUI's real mouse and keyboard paths:
//! click, type, Return, Backspace, arrows, the slash menu for every block, selection, typing
//! shortcuts, undo and redo. After each step it checks that the caret (or the selected block) is
//! drawn on screen and that the text went where it should, saves a PNG, and prints a report.
//! It exits with an error when any check fails.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use gpui::{AppContext, Focusable, HeadlessAppContext, WindowHandle, px, size};

use crate::shots::{save, settle};
use crate::viewer::Viewer;

/// What one step left behind (from `Viewer::shots_probe`).
#[derive(Debug, Clone, Default)]
pub struct Probe {
    pub caret: Option<(String, usize)>,
    /// The caret has a place on a page.
    pub caret_rect: bool,
    /// ... and that place is inside the window.
    pub caret_shown: bool,
    pub selected: Option<String>,
    pub block_shown: bool,
    /// The top-level type of the block the caret (or selection) is in.
    pub kind: Option<String>,
    pub text: Option<String>,
    pub types: Vec<String>,
    pub selection: usize,
    pub slash_open: bool,
}

impl Probe {
    fn visible(&self) -> bool {
        self.caret_shown || (self.caret.is_none() && self.block_shown)
    }

    fn short(&self) -> String {
        format!(
            "caret {:?} drawn {} on screen {}, selected {:?}, in {:?}, text {:?}",
            self.caret.as_ref().map(|c| (c.0.chars().take(8).collect::<String>(), c.1)),
            self.caret_rect,
            self.caret_shown,
            self.selected.as_ref().map(|s| s.chars().take(8).collect::<String>()),
            self.kind,
            self.text
        )
    }
}

struct Run {
    cx: HeadlessAppContext,
    window: WindowHandle<Viewer>,
    out: PathBuf,
    shots: usize,
    checks: usize,
    failures: Vec<String>,
    /// Set while testing a block that is known not to work yet: its failures are listed apart.
    gap: Option<&'static str>,
    gaps: Vec<String>,
}

impl Run {
    fn wait(&mut self) {
        for _ in 0..4 {
            self.cx.run_until_parked();
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    fn keys(&mut self, keys: &[&str]) {
        // `Keystroke::parse` keeps its source: leak the few short key names the test uses.
        for key in keys {
            let source: &'static str = Box::leak(key.to_string().into_boxed_str());
            let stroke = gpui::Keystroke::parse(source).unwrap_or_else(|_| panic!("key {key}"));
            let _ = self.cx.update_window(self.window.into(), move |_, window, cx| {
                window.dispatch_keystroke(stroke, cx);
            });
            self.wait();
        }
    }

    /// Text as the platform's input system hands it in (what a key press with a character does).
    fn text(&mut self, text: &str) {
        for ch in text.chars() {
            let ch = ch.to_string();
            let _ = self.window.update(&mut self.cx, move |viewer, window, cx| viewer.shots_text_input(&ch, window, cx));
            self.wait();
        }
    }

    /// Types letters, digits, spaces and "/" as key presses, anything else as text input.
    fn type_str(&mut self, text: &str) {
        for ch in text.chars() {
            match ch {
                ' ' => self.keys(&["space"]),
                c if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '/' => self.keys(&[&c.to_string()]),
                c => self.text(&c.to_string()),
            }
        }
    }

    fn click(&mut self, at: gpui::Point<gpui::Pixels>) {
        let _ = self.cx.update_window(self.window.into(), move |_, window, cx| {
            window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: at, modifiers: Default::default(), pressed_button: None }), cx);
            window.dispatch_event(gpui::PlatformInput::MouseDown(gpui::MouseDownEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1, first_mouse: false }), cx);
            window.dispatch_event(gpui::PlatformInput::MouseUp(gpui::MouseUpEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1 }), cx);
        });
        self.wait();
    }

    fn probe(&mut self) -> Probe {
        // Let the layout thread finish so the probe sees what a person sees a moment later.
        settle_briefly(&mut self.cx);
        self.window.update(&mut self.cx, |viewer, window, _| viewer.shots_probe(window)).unwrap_or_default()
    }

    fn check(&mut self, ok: bool, what: impl Into<String>) {
        self.checks += 1;
        if !ok {
            let what = what.into();
            match self.gap {
                Some(why) => {
                    eprintln!("  KNOWN {what} ({why})");
                    self.gaps.push(format!("{what} ({why})"));
                }
                None => {
                    eprintln!("  FAIL {what}");
                    self.failures.push(what);
                }
            }
        }
    }

    /// Checks that the caret or the selected block is drawn on screen.
    fn visible(&mut self, step: &str) -> Probe {
        let probe = self.probe();
        let ok = probe.visible();
        self.check(ok, format!("{step}: caret not visible ({})", probe.short()));
        probe
    }

    fn shot(&mut self, name: &str) {
        self.shots += 1;
        let name = format!("{:03}-{name}", self.shots);
        settle(&mut self.cx);
        let _ = save(&mut self.cx, self.window.into(), &self.out, &name);
    }

    fn page_point(&mut self, x: f32, y: f32) -> Option<gpui::Point<gpui::Pixels>> {
        self.window.update(&mut self.cx, |viewer, _, _| viewer.shots_page_point(x, y)).ok().flatten()
    }

    fn point_of(&mut self, block: &str, offset: usize) -> Option<gpui::Point<gpui::Pixels>> {
        let block = block.to_string();
        self.window.update(&mut self.cx, move |viewer, _, _| viewer.shots_point_of(&block, offset)).ok().flatten()
    }

    fn end_paragraph(&mut self) {
        let _ = self.window.update(&mut self.cx, |viewer, _, cx| viewer.shots_end_paragraph(cx));
        settle_briefly(&mut self.cx);
    }
}

fn settle_briefly(cx: &mut HeadlessAppContext) {
    for _ in 0..8 {
        cx.run_until_parked();
        std::thread::sleep(Duration::from_millis(30));
    }
}

fn slug(label: &str) -> String {
    label.to_lowercase().replace(' ', "-")
}

pub fn run(out: PathBuf) -> anyhow::Result<()> {
    std::fs::create_dir_all(&out)?;
    let mut cx = HeadlessAppContext::with_platform(gpui_platform::bench_text_system(), Arc::new(crate::icons::Assets), gpui_platform::current_headless_renderer);
    cx.update(|cx| {
        gpui_component::init(cx);
        crate::theme::load_fonts(cx);
        crate::bind_keys(cx);
        crate::menus::install(cx);
    });
    let library = underleaf_editor::library::Library::new(crate::home::library_dir());
    let path = library.create("Untitled", None).and_then(|p| library.absolute(&p)).map_err(anyhow::Error::msg)?;
    let window = cx.open_window(size(px(1180.0), px(860.0)), |window, cx| {
        let view = cx.new(|cx| Viewer::new(Some(path.clone()), window, cx));
        window.focus(&view.focus_handle(cx), cx);
        view
    })?;
    settle(&mut cx);
    let mut run = Run { cx, window, out, shots: 0, checks: 0, failures: Vec::new(), gap: None, gaps: Vec::new() };
    run.shot("blank");

    // A blank document: a click anywhere on the page puts the caret in it.
    eprintln!("blank page");
    if let Some(at) = run.page_point(300.0, 500.0) {
        run.click(at);
    }
    run.visible("click on a blank page");
    run.type_str("hello");
    let probe = run.visible("typing on a blank page");
    run.check(probe.text.as_deref() == Some("hello"), format!("typing on a blank page: text {:?}", probe.text));
    run.keys(&["enter"]);
    run.visible("return at the end of a paragraph");
    run.shot("return");
    run.type_str("world");
    let probe = run.visible("typing after return");
    run.check(probe.text.as_deref() == Some("world"), format!("typing after return: text {:?}", probe.text));
    // Return as macOS's input system may hand it in: as text.
    run.text("\r");
    run.visible("return handed in as text");
    run.type_str("again");
    let probe = run.visible("typing after return as text");
    run.check(probe.text.as_deref() == Some("again"), format!("typing after return as text: text {:?}", probe.text));
    run.shot("return-as-text");

    // Clicking back into an earlier line.
    let first = run.window.update(&mut run.cx, |viewer, _, _| viewer.shots_first_text_block()).ok().flatten();
    if let Some(first) = first {
        if let Some(at) = run.point_of(&first, 2) {
            run.click(at);
            let probe = run.visible("click in the first line");
            run.check(probe.caret.as_ref().is_some_and(|c| c.0 == first), format!("click in the first line: caret went to {:?}", probe.caret));
        }
    }

    // Selection, typing over it, undo and redo.
    eprintln!("selection, undo");
    run.end_paragraph();
    run.type_str("hello world");
    run.keys(&["shift-left", "shift-left", "shift-left", "shift-left", "shift-left"]);
    let probe = run.probe();
    run.check(probe.selection > 0, "shift and arrows select text");
    run.shot("selection");
    run.type_str("there");
    let probe = run.visible("typing over a selection");
    run.check(probe.text.as_deref() == Some("hello there"), format!("typing over a selection: text {:?}", probe.text));
    run.keys(&["ctrl-z"]);
    let probe = run.visible("undo");
    run.check(probe.text.as_deref() != Some("hello there"), format!("undo: text still {:?}", probe.text));
    run.keys(&["ctrl-shift-z"]);
    let probe = run.visible("redo");
    run.check(probe.text.as_deref() == Some("hello there"), format!("redo: text {:?}", probe.text));
    run.keys(&["ctrl-a"]);
    let probe = run.probe();
    run.check(probe.selection > 0, "select all");
    run.keys(&["right"]);

    // Main's typing shortcuts.
    eprintln!("typing shortcuts");
    for (typed, want) in [("a -> b", "a → b"), ("1/2 ", "½ "), ("\"q\"", "\u{201c}q\u{201d}"), ("**bold** ", "bold "), ("_it_ ", "it "), ("`code` ", "code ")] {
        run.end_paragraph();
        run.type_str(typed);
        let probe = run.visible(&format!("typing shortcut {typed:?}"));
        run.check(probe.text.as_deref() == Some(want), format!("typing shortcut {typed:?}: text {:?}, wanted {want:?}", probe.text));
    }
    run.end_paragraph();
    run.type_str("---");
    let probe = run.visible("--- makes a divider");
    run.check(probe.types.iter().any(|t| t == "hr"), "--- makes a divider");
    run.end_paragraph();
    run.type_str("```");
    let probe = run.visible("``` makes a code block");
    run.check(probe.kind.as_deref() == Some("code_block"), format!("``` makes a code block: caret in {:?}", probe.kind));
    run.type_str("let x");
    let probe = run.visible("typing in a code block from ```");
    run.check(probe.text.as_deref() == Some("let x"), format!("typing in a code block from ```: text {:?}", probe.text));
    run.shot("shortcuts");

    // Every block in the slash menu.
    for (group, item) in crate::viewer::slash_items() {
        if group == "Inline" {
            continue;
        }
        let label = item.label;
        eprintln!("block {label}");
        // Record blocks print nothing until they have content, and main fills them in on the page;
        // the native app doesn't edit them in place yet, so there is nothing to see after inserting.
        run.gap = matches!(label, "Bibliography" | "Key figures" | "Cover page").then_some("draws nothing while empty: in-place editing not ported yet");
        run.end_paragraph();
        let before = run.probe().types.len();
        run.type_str(&format!("/{}", label.to_lowercase()));
        let probe = run.probe();
        run.check(probe.slash_open, format!("{label}: slash menu open while typing /{}", label.to_lowercase()));
        run.keys(&["enter"]);
        let probe = run.visible(&format!("{label}: right after inserting"));
        run.check(probe.types.len() >= before, format!("{label}: block count {} -> {}", before, probe.types.len()));
        run.check(!probe.slash_open, format!("{label}: slash menu closed"));
        if let Some(text) = &probe.text {
            run.check(!text.contains('/'), format!("{label}: the /query was left in the text: {text:?}"));
        }
        let kind = probe.kind.clone().unwrap_or_default();
        if probe.caret.is_some() {
            // A block with text: type, Return, Backspace, arrows, then a click on it.
            let start = probe.text.clone().unwrap_or_default();
            run.type_str("abc");
            let typed = run.visible(&format!("{label} ({kind}): typing"));
            let ok = typed.text.as_deref().is_some_and(|t| t.contains("abc") && t.chars().count() == start.chars().count() + 3);
            run.check(ok, format!("{label} ({kind}): typed \"abc\" into {:?}, text now {:?}", start, typed.text));
            if !start.is_empty() {
                run.check(false, format!("{label} ({kind}): new block starts with text {start:?}"));
            }
            run.shot(&format!("block-{}", slug(label)));
            let block = typed.caret.clone().map(|c| c.0).unwrap_or_default();
            run.keys(&["enter"]);
            run.visible(&format!("{label} ({kind}): return"));
            run.type_str("d");
            run.visible(&format!("{label} ({kind}): typing after return"));
            run.keys(&["backspace"]);
            run.visible(&format!("{label} ({kind}): backspace"));
            run.keys(&["backspace"]);
            run.visible(&format!("{label} ({kind}): backspace joins"));
            for key in ["left", "right", "up", "down", "home", "end"] {
                run.keys(&[key]);
                run.visible(&format!("{label} ({kind}): {key}"));
            }
            run.end_paragraph();
            let target = block.clone();
            let _ = run.window.update(&mut run.cx, move |viewer, _, cx| viewer.shots_scroll_to(&target, cx));
            settle_briefly(&mut run.cx);
            if let Some(at) = run.point_of(&block, 1) {
                run.click(at);
                let probe = run.visible(&format!("{label} ({kind}): click on its text"));
                run.check(probe.caret.as_ref().is_some_and(|c| c.0 == block), format!("{label} ({kind}): click on its text put the caret in {:?}", probe.caret));
            } else {
                run.check(false, format!("{label} ({kind}): no caret place for its text"));
            }
        } else {
            // A block with no text of its own (a figure): it is selected; arrows leave it.
            run.check(probe.selected.is_some(), format!("{label}: neither caret nor selection after inserting ({})", probe.short()));
            run.shot(&format!("block-{}", slug(label)));
            run.keys(&["down"]);
            run.visible(&format!("{label} ({kind}): down from the selected block"));
            run.keys(&["up"]);
            run.visible(&format!("{label} ({kind}): up back to it"));
        }
        run.keys(&["ctrl-z"]);
        run.visible(&format!("{label} ({kind}): undo"));
        run.keys(&["ctrl-shift-z"]);
        run.visible(&format!("{label} ({kind}): redo"));
    }
    run.shot("end");

    run.gap = None;
    let list = |items: &[String]| items.iter().map(|f| format!("- {f}\n")).collect::<String>();
    let report = format!(
        "editor test: {} checks, {} failed, {} known gaps\n{}{}",
        run.checks,
        run.failures.len(),
        run.gaps.len(),
        list(&run.failures),
        if run.gaps.is_empty() { String::new() } else { format!("known gaps:\n{}", list(&run.gaps)) }
    );
    std::fs::write(run.out.join("report.txt"), &report)?;
    eprintln!("{report}");
    if run.failures.is_empty() { Ok(()) } else { anyhow::bail!("{} editor checks failed", run.failures.len()) }
}
