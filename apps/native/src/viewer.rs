//! The document window: Typst pages on a desk, scrolled with a virtual list so
//! only the pages in view are drawn, a toolbar and a right sidebar.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Instant;

use gpui::{
    App, Bounds, Context, ElementInputHandler, Entity, EntityInputHandler, FocusHandle, Focusable, ListAlignment,
    ListState, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, ClipboardItem, ObjectFit, Pixels, Render, UTF16Selection, canvas,
    ScrollEvent, SharedString, Window,
    actions, div, img, list, point, prelude::*, px, rgb, rgba, size,
};

mod block_panel;
mod coach;
mod dock;
mod document_tab;
mod block_menu;
mod download;
mod slash;
mod selection_bar;
mod drop;
mod colors;
mod refs;
mod block_drag;

/// Every slash menu row with its group (the editor test inserts each).
#[cfg(feature = "shots")]
pub(crate) fn slash_items() -> Vec<(&'static str, &'static crate::inserts::Item)> {
    slash::matches("")
}

pub(crate) fn dropped_document(path: &std::path::Path) -> bool {
    drop::kind(path) == drop::Dropped::Document
}
mod history;
pub(crate) use history::when;
mod link;
mod palette;
mod panels;
mod turns;

use crate::caret::Editor;
use gpui_component::input::{Input, InputEvent, InputState};
use gpui_component::menu::ContextMenuExt;
use crate::document::Document;
use crate::editing;
use crate::pages::{Density, PageImages, Slot, rasterize};

actions!(
    underleaf,
    [
        ZoomIn, ZoomOut, ZoomReset, ToggleSidebar, Quit, Backspace, Delete, Left, Right, Up, Down, SelectLeft, SelectRight,
        SelectUp, SelectDown, LineStart, LineEnd, SelectLineStart, SelectLineEnd, SelectAll, Newline, SoftBreak, Copy, Cut,
        Paste, Undo, Redo, OpenFile, ToggleBold, ToggleItalic, ToggleUnderline, Indent, Outdent, WordLeft, WordRight,
        SelectWordLeft, SelectWordRight, Find, FindByMeaning, TakeTour, FindNext, FindPrevious, ToggleOutline, ExportPdf, InsertLink, PageBreak,
        NewDocument, GoHome, Escape, CommandPalette, VersionHistory, Import, OpenSettings, Save, Print, FindReplace, ZoomFit,
        Reload, ToggleStrikethrough, ToggleCode, ToggleSubscript, ToggleSuperscript, ToggleHighlight, CloseWindow,
        Noop, OpenAbout, Hide, HideOthers, ShowAll, Minimize, Maximize, DuplicateBlock, MoveBlockUp, MoveBlockDown
    ]
);

/// Help > a page on the website, or mail.
#[derive(Clone, PartialEq, Debug, gpui::Action)]
#[action(namespace = underleaf, no_json)]
pub struct OpenLink(pub String);

/// File > Open Recent > a document.
#[derive(Clone, PartialEq, Debug, gpui::Action)]
#[action(namespace = underleaf, no_json)]
pub struct OpenRecent(pub String);

/// Points to logical pixels at 100 percent: 96 pixels per inch over 72 points per inch.
const PX_PER_PT: f32 = 96.0 / 72.0;
const ZOOM_STEPS: [f32; 11] = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0, 3.0];
const PAGE_GAP: f32 = 24.0;
const SIDEBAR_WIDTH: f32 = 380.0;
/// The outline's strip of desk: a 20 px inset, the 224 px list and a 20 px gap before the page.
const OUTLINE_WIDTH: f32 = 264.0;
const TOOLBAR_HEIGHT: f32 = 52.0;

pub struct Viewer {
    document: Option<Document>,
    error: Option<String>,
    zoom_step: usize,
    sidebar: bool,
    images: PageImages,
    /// The last image drawn for each page, shown while a changed page renders (never a blank page).
    shown: HashMap<usize, std::sync::Arc<gpui::RenderImage>>,
    list: ListState,
    focus: FocusHandle,
    opened_ms: f64,
    editor: Editor,
    /// Where each visible page was drawn in the window this frame, for clicks and the IME.
    page_bounds: Rc<RefCell<HashMap<usize, Bounds<Pixels>>>>,
    /// The left button went down on a page and is still held: moves extend the selection.
    dragging: bool,
    /// The pending save, started 300 ms after the last edit.
    save_timer: Option<gpui::Task<()>>,
    saving: bool,
    /// Shown in the toolbar: saved, saving, or why a save failed.
    save_status: SharedString,
    /// The title being renamed in the header.
    title_edit: Option<Entity<InputState>>,
    agent: Entity<crate::agent::AgentPanel>,
    /// Blocks changed by an agent turn not yet accepted or undone, tinted on the page.
    turn_blocks: rustc_hash::FxHashSet<String>,
    tab: Tab,
    find: panels::Find,
    coach: coach::Coach,
    link: link::LinkBar,
    palette: palette::Palette,
    dock_menu: Option<dock::DockMenu>,
    /// The side panel's open drop-down, by its key.
    open_select: Option<&'static str>,
    history: history::History,
    download: download::Download,
    /// The block under the pointer, whose handle opens the block menu.
    hover: Option<block_menu::Hover>,
    /// The slash menu, while open.
    slash: Option<slash::Slash>,
    /// The floating toolbar over selected text.
    selection_bar: selection_bar::SelectionBar,
    /// The reference and citation picker.
    refs: refs::Picker,
    /// Where a dragged block would land: beside this block, after it or not.
    drop_line: Option<(String, bool)>,
    /// The caret as last drawn, so the desk scrolls to it when it moves out of view.
    followed: Option<(String, usize)>,
    /// The block handle's open menu, where it was opened (window pixels).
    handle_menu: Option<(Entity<gpui_component::menu::PopupMenu>, gpui::Point<Pixels>, gpui::Subscription)>,
    fields: document_tab::DocumentFields,
    option_inputs: block_panel::OptionInputs,
    /// The outline rail beside the page is shown.
    outline: bool,
    /// The window is wide enough for the outline beside the page.
    outline_fits: bool,
    /// The outline is open over the desk (a window too narrow for the rail).
    outline_float: bool,
    /// The page scaled down to fit the desk (1 when it fits).
    fit: f32,
    /// A newer Underleaf is installed and waits for a restart.
    update_ready: Option<SharedString>,
    /// The selected block's source (TeX, Mermaid, code), edited in the Block tab.
    source: Entity<gpui_component::input::TextareaState>,
    /// Which block `source` holds.
    source_block: Option<String>,
}

/// The sidebar's tabs, as in the web editor's side panel.
#[derive(Clone, Copy, PartialEq)]
enum Tab {
    Agent,
    Insert,
    Block,
    Document,
    Info,
}

impl Viewer {
    pub(crate) fn new(path: Option<PathBuf>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut viewer = Viewer {
            document: None,
            error: None,
            zoom_step: 5,
            sidebar: true,
            images: PageImages::default(),
            shown: HashMap::new(),
            list: ListState::new(0, ListAlignment::Top, px(800.0)),
            focus: cx.focus_handle(),
            opened_ms: 0.0,
            editor: Editor::default(),
            page_bounds: Rc::default(),
            dragging: false,
            save_timer: None,
            saving: false,
            save_status: SharedString::default(),
            title_edit: None,
            agent: cx.new(|cx| crate::agent::AgentPanel::new(window, cx)),
            turn_blocks: Default::default(),
            tab: Tab::Agent,
            find: panels::Find::new(window, cx),
            coach: Default::default(),
            link: link::LinkBar::new(window, cx),
            palette: palette::Palette::new(window, cx),
            dock_menu: None,
            open_select: None,
            history: history::History::new(window, cx),
            download: download::Download::default(),
            hover: None,
            slash: None,
            selection_bar: selection_bar::SelectionBar::new(window, cx),
            refs: refs::Picker::new(window, cx),
            drop_line: None,
            followed: None,
            handle_menu: None,
            fields: document_tab::DocumentFields::new(window, cx),
            option_inputs: Default::default(),
            outline: true,
            outline_fits: true,
            outline_float: false,
            fit: 1.0,
            update_ready: None,
            source: cx.new(|cx| gpui_component::input::TextareaState::new(window, cx)),
            source_block: None,
        };
        cx.subscribe(&viewer.source, |this, source, event: &gpui_component::input::InputEvent, cx| {
            if let gpui_component::input::InputEvent::Change = event {
                let text = source.read(cx).value().to_string();
                if let Some(id) = this.source_block.clone() {
                    this.edit(cx, |e, d| e.set_source(d, &id, &text));
                }
            }
        })
        .detach();
        // Closing the window saves, and with no window left the Open browser comes back.
        window.on_window_should_close(cx, |window, cx| {
            if let Some(Some(viewer)) = window.root::<Viewer>() {
                viewer.update(cx, |viewer, _| viewer.flush());
            }
            true
        });
        cx.on_release(|_, cx| crate::windows::editor_closed(cx)).detach();
        cx.subscribe(&viewer.agent, |this, agent, event: &crate::agent::PanelEvent, cx| this.agent_event(agent, event, cx)).detach();
        match path {
            Some(path) => viewer.load(path, window),
            None => {}
        }
        let file = viewer.document.as_ref().map(|d| d.path.clone());
        viewer.agent.update(cx, |agent, cx| agent.set_file(file, cx));
        viewer.follow_layout(cx);
        viewer.watch(cx);
        viewer.check_for_updates(cx);
        Self::apply_appearance(window, cx);
        cx.observe_window_appearance(window, |_, window, cx| Self::apply_appearance(window, cx)).detach();
        viewer
    }

    /// Light or dark with the system (`UNDERLEAF_THEME=light|dark` overrides it).
    fn apply_appearance(window: &mut Window, cx: &mut Context<Self>) {
        let dark = match std::env::var("UNDERLEAF_THEME").as_deref() {
            Ok("dark") => true,
            Ok("light") => false,
            _ => matches!(window.appearance(), gpui::WindowAppearance::Dark | gpui::WindowAppearance::VibrantDark),
        };
        crate::theme::set_dark(dark);
        let mode = if dark { gpui_component::ThemeMode::Dark } else { gpui_component::ThemeMode::Light };
        gpui_component::Theme::change(mode, None, cx);
        cx.notify();
    }

    /// Looks for a newer release 30 seconds after launch, then every 6 hours, as the Tauri app does.
    fn check_for_updates(&self, cx: &mut Context<Self>) {
        if !crate::update::enabled() {
            return;
        }
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(underleaf_updater::FIRST_CHECK).await;
            loop {
                let ready = cx.background_executor().spawn(async { crate::update::check() }).await;
                if let Some(version) = ready {
                    let shown = this.update(cx, |this, cx| {
                        this.update_ready = Some(version.into());
                        cx.notify();
                    });
                    if shown.is_err() {
                        return;
                    }
                }
                cx.background_executor().timer(underleaf_updater::CHECK_EVERY).await;
            }
        })
        .detach();
    }

    /// Puts the caret in the first page's text, as a click there would (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_place_caret(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        let Some(document) = self.document.as_ref() else { return };
        self.editor.place(document, 0, 120.0, 400.0, false);
        self.editor.refresh(document);
        cx.notify();
    }

    /// Selects the first top-level block of a type (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_select(&mut self, kind: &str, cx: &mut Context<Self>) {
        let Some(document) = self.document.as_ref() else { return };
        let id = document.value["content"].as_array().into_iter().flatten().find(|b| b["type"] == kind).and_then(|b| b["id"].as_str()).map(str::to_string);
        if let Some(id) = id {
            self.editor.select_block_whole(&id);
            self.editor.refresh(document);
        }
        cx.notify();
    }

    /// Shows a side panel tab by name (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_open_select(&mut self, key: Option<&'static str>, cx: &mut Context<Self>) {
        self.open_select = key;
        cx.notify();
    }

    /// The caret's block and its text (screenshots check typing with it).
    #[cfg(feature = "shots")]
    /// The first top-level block with text (the editor test clicks into it).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_first_text_block(&self) -> Option<String> {
        let value = &self.document.as_ref()?.value;
        value["content"].as_array()?.iter().filter_map(|b| b["id"].as_str()).find(|id| editing::block_text(value, id).is_some_and(|t| !t.is_empty())).map(str::to_string)
    }

    /// What the editor test checks after each step.
    #[cfg(feature = "shots")]
    pub(crate) fn shots_probe(&self, window: &Window) -> crate::flow::Probe {
        let document = self.document.as_ref();
        let value = document.map(|d| &d.value);
        let caret = self.editor.caret.as_ref().map(|c| (c.block.clone(), c.offset));
        let top_of = |id: &str| value.and_then(|v| editing::top_level(v, id));
        let kind_of = |id: &str| top_of(id).and_then(|t| value.and_then(|v| editing::block(v, &t)).and_then(|b| b["type"].as_str().map(str::to_string)));
        let focus = caret.as_ref().map(|c| c.0.clone()).or(self.editor.block.clone());
        let viewport = window.viewport_size();
        let on_screen = |b: Bounds<Pixels>| b.top() >= px(TOOLBAR_HEIGHT) && b.bottom() <= viewport.height && b.left() >= px(0.0) && b.right() <= viewport.width;
        let caret_shown = self.caret_bounds().is_some_and(on_screen);
        let block_shown = self.editor.block_rect.is_some() && self.editor.block.is_some();
        crate::flow::Probe {
            text: caret.as_ref().and_then(|c| value.and_then(|v| editing::block_text(v, &c.0))),
            caret,
            caret_rect: self.editor.rect.is_some(),
            caret_shown,
            selected: self.editor.block.clone(),
            block_shown,
            kind: focus.as_deref().and_then(kind_of),
            types: value.and_then(|v| v["content"].as_array()).map(|c| c.iter().map(|b| b["type"].as_str().unwrap_or("?").to_string()).collect()).unwrap_or_default(),
            selection: self.editor.selection_rects.len(),
            slash_open: self.slash.is_some(),
        }
    }

    /// Test setup: an empty paragraph at the end of the document, with the caret in it.
    #[cfg(feature = "shots")]
    pub(crate) fn shots_end_paragraph(&mut self, cx: &mut Context<Self>) {
        let Some(document) = self.document.as_ref() else { return };
        let last = document.value["content"].as_array().and_then(|c| c.last()).cloned().unwrap_or_default();
        let empty_p = last["type"] == "p" && last.get("listStyleType").is_none() && last["id"].as_str().and_then(|id| editing::block_text(&document.value, id)).is_some_and(|t| t.is_empty());
        if !empty_p {
            self.edit(cx, |editor, document| editor.change_content(document, |content| content.push(editing::paragraph())));
        }
        let Some(document) = self.document.as_ref() else { return };
        let Some(id) = document.value["content"].as_array().and_then(|c| c.last()).and_then(|b| b["id"].as_str()).map(str::to_string) else { return };
        self.slash = None;
        self.editor.block = None;
        self.editor.select_range(&id, 0..0);
        self.editor.refresh(document);
        self.reveal_caret();
        cx.notify();
    }

    /// Scrolls so a block's text is in view (the editor test, before clicking it).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_scroll_to(&mut self, block: &str, cx: &mut Context<Self>) {
        let Some((page, _, top, _)) = self.document.as_ref().and_then(|d| d.geometry.caret_rect(block, 0)) else { return };
        let scale = PX_PER_PT * self.zoom();
        self.list.scroll_to(gpui::ListOffset { item_ix: page.saturating_sub(1), offset_in_item: px((top as f32 * scale - 200.0).max(0.0)) });
        cx.notify();
    }

    /// Where a click lands on a block's text at `offset` (the middle of its caret line), in the window.
    #[cfg(feature = "shots")]
    pub(crate) fn shots_point_of(&self, block: &str, offset: usize) -> Option<gpui::Point<Pixels>> {
        let document = self.document.as_ref()?;
        let (page, x, top, bottom) = document.geometry.caret_rect(block, offset)?;
        let bounds = self.page_bounds.borrow().get(&page.saturating_sub(1)).copied()?;
        let scale = PX_PER_PT * self.zoom();
        Some(point(bounds.left() + px(x as f32 * scale + 1.0), bounds.top() + px(((top + bottom) / 2.0) as f32 * scale)))
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_text_input(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        use gpui::EntityInputHandler;
        self.replace_text_in_range(None, text, window, cx);
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_caret_text(&self) -> Option<(String, usize, String)> {
        let caret = self.editor.caret.as_ref()?;
        let text = editing::block_text(&self.document.as_ref()?.value, &caret.block)?;
        Some((caret.block.clone(), caret.offset, text))
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_agent(&mut self, talk: bool, cx: &mut Context<Self>) {
        self.tab = Tab::Agent;
        self.agent.update(cx, |agent, cx| agent.shots_fake(talk, cx));
        cx.notify();
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_agent_menu(&mut self, menu: &str, cx: &mut Context<Self>) {
        self.agent.update(cx, |agent, cx| agent.shots_menu(menu, cx));
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_cell_color(&mut self, cx: &mut Context<Self>) {
        let Some(document) = self.document.as_ref() else { return };
        let Some(table) = document.value["content"].as_array().into_iter().flatten().find(|b| b["type"] == "table").and_then(|b| b["id"].as_str()).map(str::to_string) else { return };
        let Some(cell) = crate::tables::cell_paragraph(&document.value, &table, 1, 1) else { return };
        self.editor.select_between(crate::caret::Pos { block: cell.clone(), offset: 0 }, crate::caret::Pos { block: cell, offset: 0 });
        self.edit(cx, |e, d| e.cell_background(d, Some("#FCE4CD")));
        let colored = serde_json::to_string(&self.document.as_ref().unwrap().value).unwrap_or_default().contains("#FCE4CD");
        eprintln!("cell colored: {colored}");
        self.dock_menu = Some(dock::DockMenu::More);
        cx.notify();
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_refs(&mut self, mode: &str, window: &mut Window, cx: &mut Context<Self>) {
        match mode {
            "ref" => self.open_refs(refs::Mode::Ref, 0, window, cx),
            "cite" => {
                if let Some(document) = self.document.as_ref() {
                    self.editor.place(document, 0, 120.0, 400.0, false);
                    self.editor.refresh(document);
                }
                self.open_refs(refs::Mode::Cite, 0, window, cx)
            }
            _ => {
                let count = serde_json::to_string(&self.document.as_ref().map(|d| d.value.clone()).unwrap_or_default()).unwrap_or_default().matches("\"type\":\"ref\"").count();
                eprintln!("refs in document: {count}");
            }
        }
    }

    /// A point on the first page (points from its corner) in the window.
    #[cfg(feature = "shots")]
    pub(crate) fn shots_page_point(&self, x: f32, y: f32) -> Option<gpui::Point<Pixels>> {
        let bounds = self.page_bounds.borrow().get(&0).copied()?;
        let scale = PX_PER_PT * self.zoom();
        Some(point(bounds.left() + px(x * scale), bounds.top() + px(y * scale)))
    }

    /// The hovered block's handle in the window, and the top-level order (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_close_handle_menu(&mut self, cx: &mut Context<Self>) {
        eprintln!("handle menu open: {}", self.handle_menu.is_some());
        self.handle_menu = None;
        cx.notify();
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_handle_point(&self) -> Option<gpui::Point<Pixels>> {
        let hover = self.hover.as_ref()?;
        let bounds = self.page_bounds.borrow().get(&hover.page).copied()?;
        let scale = PX_PER_PT * self.zoom();
        Some(point(bounds.left() + px((hover.left * scale - 26.0).max(2.0) + 12.0), bounds.top() + px(hover.top * scale + 10.0)))
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_order(&self) -> Vec<String> {
        self.document.as_ref().and_then(|d| d.value["content"].as_array().cloned()).unwrap_or_default().iter().take(6).filter_map(|b| b["id"].as_str().map(|s| s.chars().take(8).collect())).collect()
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_focused(&self, window: &Window) -> bool {
        self.focus.is_focused(window)
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_dock_menu_off(&mut self, cx: &mut Context<Self>) {
        self.dock_menu = None;
        cx.notify();
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_selection_menu(&mut self, menu: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.selection_bar.reset();
        let menu = match menu {
            "ai" => selection_bar::Menu::Ai,
            "more" => selection_bar::Menu::More,
            _ => {
                cx.notify();
                return;
            }
        };
        self.selection_bar.menu = Some(menu);
        let _ = window;
        cx.notify();
    }

    /// Screenshots: the pointer over the first heading, showing its handle.
    #[cfg(feature = "shots")]
    pub(crate) fn shots_hover(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let Some(id) = editing::headings(&document.value).first().map(|h| h.0.clone()) else { return };
        let Some(block) = document.map.as_ref().and_then(|m| m.blocks.iter().find(|b| b.id == id)) else { return };
        let left = document.map.as_ref().into_iter().flat_map(|m| m.blocks.iter()).filter(|b| b.page == block.page).filter_map(|b| document.geometry.caret_rect(&b.id, 0).map(|r| r.1 as f32)).reduce(f32::min).unwrap_or(72.0);
        self.hover = Some(block_menu::Hover { id, page: block.page - 1, top: block.top as f32, left });
        cx.notify();
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_find(&mut self, query: &str, window: &mut Window, cx: &mut Context<Self>) {
        let query = query.to_string();
        self.find.input.update(cx, |input, cx| input.set_value(query, window, cx));
        self.search(true, cx);
    }

    #[cfg(feature = "shots")]
    pub(crate) fn shots_tab(&mut self, name: &str, cx: &mut Context<Self>) {
        self.tab = match name {
            "insert" => Tab::Insert,
            "block" => Tab::Block,
            "document" => Tab::Document,
            "info" => Tab::Info,
            _ => Tab::Agent,
        };
        cx.notify();
    }

    /// Opens a document in this window, saving the current one first.
    fn load(&mut self, path: PathBuf, window: &mut Window) {
        self.flush();
        let started = Instant::now();
        match Document::open(&path) {
            Ok(document) => {
                window.set_window_title(&document.title);
                self.list = ListState::new(document.pages.len(), ListAlignment::Top, px(800.0));
                self.document = Some(document);
                self.error = None;
                self.save_status = "Saved".into();
            }
            Err(e) => self.error = Some(format!("{}: {e}", path.display())),
        }
        self.editor = Editor::default();
        self.images = PageImages::default();
        self.shown.clear();
        self.opened_ms = started.elapsed().as_secs_f64() * 1e3;
    }

    /// Takes the layout thread's results as they come (the fast page of a keystroke, then the full layout).
    fn follow_layout(&mut self, cx: &mut Context<Self>) {
        let Some(mut wake) = self.document.as_mut().and_then(Document::take_wake) else { return };
        cx.spawn(async move |this, cx| {
            use futures::StreamExt;
            while wake.next().await.is_some() {
                let alive = this.update(cx, |this, cx| {
                    let Some(document) = this.document.as_mut() else { return };
                    if document.poll() {
                        this.editor.refresh(document);
                        this.edited(cx);
                    }
                });
                if alive.is_err() {
                    return;
                }
            }
        })
        .detach();
    }

    /// The document this window shows.
    pub fn path(&self) -> Option<&std::path::Path> {
        self.document.as_ref().map(|d| d.path.as_path())
    }

    /// Saves 300 ms after the last edit, as the web editor did.
    fn schedule_save(&mut self, cx: &mut Context<Self>) {
        self.save_timer = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(std::time::Duration::from_millis(300)).await;
            let _ = this.update(cx, |this, cx| this.save_now(cx));
        }));
    }

    fn save_now(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        if self.saving || !document.dirty() {
            return;
        }
        let job = document.save_job();
        self.saving = true;
        self.save_status = "Saving…".into();
        cx.notify();
        let task = cx.background_executor().spawn(async move {
            let result = job.run();
            (job, result)
        });
        cx.spawn(async move |this, cx| {
            let (job, result) = task.await;
            let _ = this.update(cx, |this, cx| {
                this.saving = false;
                let Some(document) = this.document.as_mut() else { return };
                match result {
                    Ok(saved) => {
                        this.save_status = "Saved".into();
                        if document.saved(&job, saved) {
                            this.reloaded(cx);
                        }
                    }
                    Err(e) => this.save_status = format!("Not saved: {e}").into(),
                }
                if this.document.as_ref().is_some_and(Document::dirty) {
                    this.schedule_save(cx);
                } else if this.history.open {
                    this.load_history(cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Saves now, on this thread (before quitting or opening another file).
    pub fn flush(&mut self) {
        let Some(document) = self.document.as_mut() else { return };
        if document.dirty() {
            let job = document.save_job();
            match job.run() {
                Ok(saved) => {
                    document.saved(&job, saved);
                }
                Err(e) => log::error!("save failed: {e:#}"),
            }
        }
    }

    /// Shows changes made to the file outside the app, checking every second while nothing is unsaved.
    fn watch(&self, cx: &mut Context<Self>) {
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(std::time::Duration::from_secs(1)).await;
                let Ok(Some((path, digest))) = this.update(cx, |this, _| {
                    let document = this.document.as_ref().filter(|d| !this.saving && !d.dirty())?;
                    Some((document.path.clone(), document.digest.clone()))
                }) else {
                    if this.upgrade().is_none() {
                        return;
                    }
                    continue;
                };
                let changed = cx.background_executor().spawn(async move { crate::document::outside_change(&path, &digest).map(|c| (c, digest)) }).await;
                let Some((opened, digest)) = changed else { continue };
                let _ = this.update(cx, |this, cx| {
                    let Some(document) = this.document.as_mut() else { return };
                    // Skip it if the document was edited or saved while the file was read.
                    if document.digest != digest || document.dirty() || this.saving {
                        return;
                    }
                    document.reload(opened);
                    this.reloaded(cx);
                });
            }
        })
        .detach();
    }

    /// After the document was replaced by a merge or an outside change.
    fn reloaded(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let gone = |id: &str| editing::block(&document.value, id).is_none();
        if self.editor.caret.as_ref().is_some_and(|c| gone(&c.block)) {
            self.editor.caret = None;
        }
        if self.editor.anchor.as_ref().is_some_and(|a| gone(&a.block)) {
            self.editor.anchor = None;
        }
        self.editor.refresh(document);
        self.edited(cx);
    }

    /// The zoom pages are drawn at: the chosen step, scaled down while the page is wider than the desk.
    fn zoom(&self) -> f32 {
        ZOOM_STEPS[self.zoom_step] * self.fit
    }

    /// Fits the page to the window, as the web editor's `placePage`: the outline rail
    /// steps aside first, then the page scales down (in 5 percent steps, so a resize
    /// doesn't render the pages again at every width).
    fn fit_desk(&mut self, window: &Window) {
        let Some(page_pt) = self.document.as_ref().and_then(|d| d.pages.iter().map(|p| p.frame.size().x.to_pt() as f32).reduce(f32::max)) else { return };
        let page = page_pt * PX_PER_PT * ZOOM_STEPS[self.zoom_step] + 2.0 * PAGE_GAP;
        let mut desk = f32::from(window.viewport_size().width) - if self.sidebar { SIDEBAR_WIDTH } else { 0.0 };
        self.outline_fits = desk - OUTLINE_WIDTH >= page;
        if self.outline && self.outline_fits {
            desk -= OUTLINE_WIDTH;
        }
        let fit = if desk >= page { 1.0 } else { ((desk - 2.0 * PAGE_GAP) / (page - 2.0 * PAGE_GAP) * 20.0).floor().max(6.0) / 20.0 };
        if fit != self.fit {
            self.fit = fit;
            let count = self.document.as_ref().map_or(0, |d| d.pages.len());
            self.list.reset(count);
        }
    }

    /// Main's zoom control at the desk's bottom right: zoom out, the scale (click to fit the
    /// window again), zoom in.
    fn zoom_control(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let percent = format!("{}%", (self.zoom() * 100.0).round());
        let step = self.zoom_step;
        let end = |id: &'static str, name: &'static str, label: &'static str, enabled: bool| {
            div()
                .id(id)
                .size(px(28.0))
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .tooltip(crate::icons::tip(label))
                .when(!enabled, |b| b.opacity(0.4))
                .when(enabled, |b| b.hover(|s| s.bg(crate::theme::hover())))
                .child(crate::icons::icon(name, crate::theme::ink_soft()).size(px(14.0)))
        };
        div()
            .absolute()
            .right(px(16.0))
            .bottom(px(16.0))
            .flex()
            .items_center()
            .gap(px(2.0))
            .p(px(2.0))
            .rounded_full()
            .bg(crate::theme::surface_raised())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_md()
            .occlude()
            .child(end("zoom-out", "minus", if cfg!(target_os = "macos") { "Zoom out (⌘-)" } else { "Zoom out (Ctrl+-)" }, step > 0).on_click(cx.listener(move |this, _, _, cx| this.set_zoom_step(step.saturating_sub(1), cx))))
            .child(
                div()
                    .id("zoom-fit")
                    .h(px(28.0))
                    .min_w(px(48.0))
                    .px_1()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded_full()
                    .text_xs()
                    .text_color(crate::theme::ink_muted())
                    .hover(|s| s.bg(crate::theme::hover()).text_color(crate::theme::ink()))
                    .tooltip(crate::icons::tip(if step == 5 { "Fitted to the window" } else if cfg!(target_os = "macos") { "Fit to window (⌘0)" } else { "Fit to window (Ctrl+0)" }))
                    .on_click(cx.listener(|this, _, _, cx| this.set_zoom_step(5, cx)))
                    .child(percent),
            )
            .child(end("zoom-in", "plus", if cfg!(target_os = "macos") { "Zoom in (⌘+)" } else { "Zoom in (Ctrl+=)" }, step + 1 < ZOOM_STEPS.len()).on_click(cx.listener(move |this, _, _, cx| this.set_zoom_step(step + 1, cx))))
    }

    fn set_zoom_step(&mut self, step: usize, cx: &mut Context<Self>) {
        let step = step.min(ZOOM_STEPS.len() - 1);
        if step != self.zoom_step {
            self.zoom_step = step;
            // Page heights changed: measure them again.
            let count = self.document.as_ref().map_or(0, |d| d.pages.len());
            self.list.reset(count);
            cx.notify();
        }
    }

    /// The page's image at the window's density, rendered in the background on first sight.
    /// The page's image at this density. While it renders, the last image drawn for the page stands in
    /// (with the fast path's bands over it), so a page never goes blank. The bool is true when the image
    /// is the page as it is now.
    fn page_image(&mut self, index: usize, density: Density, cx: &mut Context<Self>) -> (Option<std::sync::Arc<gpui::RenderImage>>, bool) {
        let Some(document) = self.document.as_mut() else { return (None, false) };
        document.density = density;
        let Some(&hash) = document.hashes.get(index) else { return (None, false) };
        match self.images.get(hash, density) {
            Some(Slot::Ready(image)) => {
                let image = image.clone();
                self.shown.insert(index, image.clone());
                document.bands.retain(|b| b.page != index);
                return (Some(image), true);
            }
            Some(Slot::Pending) => return (self.images.nearest(hash).or_else(|| self.shown.get(&index).cloned()), false),
            None => {}
        }
        let Some(page) = document.pages.get(index).cloned() else { return (None, false) };
        self.images.start(hash, density);
        let task = cx.background_executor().spawn(async move { rasterize(&page, density) });
        cx.spawn(async move |this, cx| {
            let image = task.await;
            let _ = this.update(cx, |this, cx| {
                this.images.finish(hash, density, image);
                cx.notify();
            });
        })
        .detach();
        (self.images.nearest(hash).or_else(|| self.shown.get(&index).cloned()), false)
    }

    fn render_page(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) -> gpui::AnyElement {
        let Some(page) = self.document.as_ref().and_then(|d| d.pages.get(index)) else {
            return div().into_any_element();
        };
        let page_size = page.frame.size();
        let scale = PX_PER_PT * self.zoom();
        let (width, height) = (page_size.x.to_pt() as f32 * scale, page_size.y.to_pt() as f32 * scale);
        let density = Density::new(scale * window.scale_factor());
        let (image, current) = self.page_image(index, density, cx);
        // Strips the keystroke fast path redrew, over the page's last image until the new one is ready.
        let bands: Vec<_> = if current {
            Vec::new()
        } else {
            self.document.as_ref().map(|d| d.bands.iter().filter(|b| b.page == index).map(|b| (b.top * scale, b.height * scale, b.image.clone())).collect()).unwrap_or_default()
        };
        let caret = self
            .editor
            .rect
            .filter(|rect| rect.page == index)
            .map(|rect| (rect.x * scale, rect.top * scale, (rect.bottom - rect.top).max(4.0) * scale));
        let selection: Vec<_> = self
            .editor
            .selection_rects
            .iter()
            .filter(|r| r.page == index)
            .map(|r| (r.left * scale, r.top * scale, (r.right - r.left) * scale, (r.bottom - r.top) * scale))
            .collect();
        let has_selection = !self.editor.selection_rects.is_empty();
        let found: Vec<_> = self
            .find
            .rects
            .iter()
            .filter(|r| r.page == index)
            .map(|r| (r.left * scale, r.top * scale, (r.right - r.left) * scale, (r.bottom - r.top) * scale))
            .collect();
        let block_outline = self.editor.block_rect.filter(|r| r.page == index).map(|r| (r.top * scale, (r.bottom - r.top).max(8.0) * scale));
        let tints: Vec<_> = self.turn_tints(index).into_iter().map(|(top, height)| (top * scale, height * scale)).collect();
        let bounds_store = self.page_bounds.clone();
        let focus = self.focus.clone();
        let handle = self.block_handle(index, scale, cx);
        let drop_line = self.drop_line_on(index).map(|top| top * scale);
        div()
            .w_full()
            .flex()
            .justify_center()
            .pt(px(if index == 0 { PAGE_GAP } else { PAGE_GAP / 2.0 }))
            .pb(px(PAGE_GAP / 2.0))
            .child(
                div()
                    .w(px(width))
                    .h(px(height))
                    .flex_shrink_0()
                    .bg(rgb(0xffffff))
                    .shadow_md()
                    .relative()
                    .when_some(image, |page, image| page.child(img(image).size_full().object_fit(ObjectFit::Fill)))
                    .children(bands.into_iter().map(|(top, height, image)| img(image).absolute().left_0().top(px(top)).w_full().h(px(height)).object_fit(ObjectFit::Fill)))
                    // Records where the page sits in the window this frame.
                    .child(
                        canvas(move |bounds, _, _| { bounds_store.borrow_mut().insert(index, bounds); }, |_, _, _, _| {})
                            .absolute()
                            .inset_0(),
                    )
                    // Blocks an agent turn changed, until it is accepted or undone.
                    .children(tints.into_iter().map(|(top, height)| {
                        div().absolute().left(px(12.0 * scale)).right(px(12.0 * scale)).top(px(top - 2.0)).h(px(height + 4.0)).rounded_sm().bg(rgba(0x2f6f_ec14)).border_l_2().border_color(rgba(0x2f6f_ec99))
                    }))
                    .children(found.into_iter().map(|(x, top, width, height)| {
                        div().absolute().left(px(x)).top(px(top)).w(px(width)).h(px(height)).bg(rgba(0xf5c5_1855))
                    }))
                    .children(selection.into_iter().map(|(x, top, width, height)| {
                        div().absolute().left(px(x)).top(px(top)).w(px(width)).h(px(height)).bg(rgba(0x2f6f_ec40))
                    }))
                    .when_some(block_outline, |page, (top, height)| {
                        page.child(div().absolute().left(px(16.0 * scale)).right(px(16.0 * scale)).top(px(top - 4.0)).h(px(height + 8.0)).rounded_md().border_2().border_color(rgb(0x2f6fec)))
                    })
                    // The caret, at the character's own position on the page.
                    .when_some(caret.filter(|_| !has_selection), |page, (x, top, height)| {
                        page.child(div().absolute().left(px(x - 1.0)).top(px(top)).w(px(2.0)).h(px(height)).bg(rgb(0x2f6fec)))
                    })
                    .on_mouse_down(MouseButton::Left, cx.listener(move |this, event: &MouseDownEvent, window, cx| {
                        window.focus(&focus, cx);
                        this.click(index, event, cx);
                    }))
                    .on_mouse_move(cx.listener(move |this, event: &MouseMoveEvent, _, cx| {
                        if this.dragging && event.pressed_button == Some(MouseButton::Left) {
                            this.drag(index, event.position, cx);
                        } else if event.pressed_button.is_none() {
                            this.track_hover(index, event.position, cx);
                        }
                    }))
                    .children(handle)
                    .when_some(drop_line, |page, top| {
                        page.child(div().absolute().left(px(40.0 * scale)).right(px(40.0 * scale)).top(px(top - 1.0)).h(px(2.0)).rounded_full().bg(crate::theme::brand()))
                    }),
            )
            .into_any_element()
    }

    /// A point in the window as points on a page.
    fn page_point(&self, page: usize, position: gpui::Point<Pixels>) -> Option<(f32, f32)> {
        let bounds = self.page_bounds.borrow().get(&page).copied()?;
        let scale = PX_PER_PT * self.zoom();
        Some(((position.x - bounds.left()).as_f32() / scale, (position.y - bounds.top()).as_f32() / scale))
    }

    fn click(&mut self, page: usize, event: &MouseDownEvent, cx: &mut Context<Self>) {
        self.dock_menu = None;
        self.slash = None;
        self.selection_bar.reset();
        crate::input_log::log(format!("page {page} clicked, point {:?}", self.page_point(page, event.position)));
        let Some((x, y)) = self.page_point(page, event.position) else { return };
        // Cmd/Ctrl+click opens a link.
        if event.modifiers.secondary(cx)
            && let Some(document) = &self.document
            && let Some((block, offset)) = document.geometry.hit_test(page + 1, x as f64, y as f64)
            && let Some((url, _)) = editing::link_at(&document.value, &block, offset)
        {
            if url.starts_with("http") || url.starts_with("mailto:") {
                cx.open_url(&url);
            }
            return;
        }
        let Some(document) = &self.document else { return };
        self.editor.place(document, page, x, y, event.modifiers.shift);
        match event.click_count {
            2 => self.editor.select_word(document),
            3.. => self.editor.select_block(document),
            _ => {}
        }
        self.dragging = event.click_count == 1 && self.editor.block.is_none();
        if self.editor.block.as_ref().is_some_and(|id| editing::source_of(&document.value, id).is_some()) {
            self.tab = Tab::Block;
        }
        self.editor.refresh(document);
        cx.notify();
    }

    /// Keeps the Block tab's source field on the selected block.
    fn sync_source(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let block = self.editor.block.clone().filter(|id| self.document.as_ref().is_some_and(|d| editing::source_of(&d.value, id).is_some()));
        if block == self.source_block {
            return;
        }
        self.source_block = block.clone();
        let text = block.and_then(|id| editing::source_of(&self.document.as_ref()?.value, &id)).unwrap_or_default();
        self.source.update(cx, |source, cx| source.set_value(text, window, cx));
    }

    fn insert_image(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let paths = cx.prompt_for_paths(gpui::PathPromptOptions { files: true, directories: false, multiple: false, prompt: Some("Insert".into()) });
        cx.spawn_in(window, async move |this, cx| {
            let Ok(Ok(Some(paths))) = paths.await else { return };
            let Some(path) = paths.into_iter().next() else { return };
            let Ok(bytes) = std::fs::read(&path) else { return };
            let extension = path.extension().and_then(|e| e.to_str()).unwrap_or("png").to_string();
            let _ = this.update(cx, |this, cx| this.edit(cx, |e, d| e.insert_blocks(d, vec![editing::image(&bytes, &extension)])));
        })
        .detach();
    }

    /// Adds one of the Insert tab's blocks where it belongs.
    pub(crate) fn insert_item(&mut self, item: &'static crate::inserts::Item, cx: &mut Context<Self>) {
        self.edit(cx, |e, d| e.insert_blocks_at(d, crate::inserts::blocks(item), item.place == crate::inserts::Place::First));
    }

    fn insert_tab(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        div()
            .flex()
            .flex_col()
            .gap_3()
            .children(crate::inserts::GROUPS.iter().enumerate().map(|(g, (group, items))| {
                let tiles = items.iter().enumerate().map(|(i, item)| {
                    insert_tile(item.label, cx.listener(move |this, _, _, cx| this.insert_item(item, cx))).id(("insert", g * 100 + i))
                });
                let tiles: Vec<_> = tiles.collect();
                let extra = (*group == "Basic blocks").then(|| {
                    vec![
                        insert_tile("Image…", cx.listener(|this, _, window, cx| this.insert_image(window, cx))),
                        insert_tile("New page", cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.page_break(d)))),
                    ]
                });
                setting(group, choice_grid(2, tiles).children(extra.into_iter().flatten()))
            }))
    }

    fn block_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let options = self.block_options(window, cx);
        let has_options = options.is_some();
        let document = self.document.as_ref();
        let kind = self.source_block.as_ref().and_then(|id| editing::block(&document?.value, id)?.get("type")?.as_str().map(str::to_string));
        let label = match kind.as_deref() {
            Some("equation") => "Equation (LaTeX)",
            Some("mermaid") => "Diagram (Mermaid)",
            Some("code_block") => "Code",
            Some("terminal") => "Terminal output",
            _ => "",
        };
        let text_tools = self.text_tools(cx);
        div()
            .flex()
            .flex_col()
            .gap_3()
            .children(options)
            .children(text_tools)
            .when(kind.is_some(), |tab| {
                tab.child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(label))
                    .child(gpui_component::input::Textarea::new(&self.source).h(px(200.0)))
            })
            .when(kind.is_none() && self.editor.caret.is_none() && !has_options, |tab| {
                tab.child(div().text_xs().text_color(crate::theme::ink_soft()).child("Click text, an equation, a diagram or code on the page."))
            })
    }

    fn drag(&mut self, page: usize, position: gpui::Point<Pixels>, cx: &mut Context<Self>) {
        let Some((x, y)) = self.page_point(page, position) else { return };
        let Some(document) = &self.document else { return };
        self.editor.place(document, page, x, y, true);
        self.editor.refresh(document);
        cx.notify();
    }

    fn copy(&mut self, cut: bool, cx: &mut Context<Self>) {
        let Some(text) = self.document.as_ref().and_then(|d| self.editor.selected_text(d)) else { return };
        cx.write_to_clipboard(ClipboardItem::new_string(text));
        if cut {
            self.edit(cx, |e, d| {
                e.delete_selection(d);
            });
        }
    }

    fn paste(&mut self, cx: &mut Context<Self>) {
        let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) else { return };
        self.edit(cx, |e, d| e.paste(d, &text));
    }

    /// After an edit: drop images of pages that changed and re-measure if the page count did.
    fn edited(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        self.images.retain(&document.hashes);
        if self.list.item_count() != document.pages.len() {
            self.list.reset(document.pages.len());
        }
        cx.notify();
    }

    fn edit(&mut self, cx: &mut Context<Self>, change: impl FnOnce(&mut Editor, &mut Document)) {
        let Some(document) = self.document.as_mut() else { return };
        change(&mut self.editor, document);
        self.editor.refresh(document);
        let dirty = document.dirty();
        if self.slash.is_some() {
            self.follow_slash("");
        }
        if dirty {
            self.save_status = "Edited".into();
            self.schedule_save(cx);
            if self.find.open {
                self.search(false, cx);
            }
        }
        self.edited(cx);
    }

    /// The caret's rectangle in the window, for the input method's candidate window.
    /// When the caret moved (typing, Return, arrows, a pick) and is now off screen, scrolls to it.
    fn follow_caret(&mut self, window: &Window, cx: &mut Context<Self>) {
        let now = self.editor.caret.as_ref().map(|c| (c.block.clone(), c.offset));
        if now == self.followed || self.editor.rect.is_none() {
            return;
        }
        self.followed = now;
        let viewport = window.viewport_size();
        let shown = self.caret_bounds().is_some_and(|b| b.top() >= px(TOOLBAR_HEIGHT) && b.bottom() <= viewport.height - px(72.0));
        if !shown {
            self.reveal_caret();
            cx.notify();
        }
    }

    fn caret_bounds(&self) -> Option<Bounds<Pixels>> {
        let rect = self.editor.rect?;
        let page = self.page_bounds.borrow().get(&rect.page).copied()?;
        let scale = PX_PER_PT * self.zoom();
        Some(Bounds::new(
            point(page.left() + px(rect.x * scale), page.top() + px(rect.top * scale)),
            size(px(2.0), px((rect.bottom - rect.top) * scale)),
        ))
    }

    fn on_scroll(&mut self, event: &ScrollEvent, _window: &mut Window, cx: &mut Context<Self>) {
        // Cmd (macOS) or Ctrl with the wheel or a pinch zooms, as in other document apps.
        if !(event.modifiers.platform || event.modifiers.control) {
            return;
        }
        let dy: Pixels = event.delta.pixel_delta(px(16.0)).y;
        if dy > px(2.0) {
            self.set_zoom_step(self.zoom_step + 1, cx);
        } else if dy < px(-2.0) {
            self.set_zoom_step(self.zoom_step.saturating_sub(1), cx);
        }
        cx.stop_propagation();
    }

    /// The editor's header, as main draws it: the title centered (double-click to rename), and on the
    /// right the command palette, version history, Download and the side panel.
    fn toolbar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let title: SharedString = self.document.as_ref().map_or("Underleaf".into(), |d| if d.title.trim().is_empty() { "Untitled document".into() } else { d.title.clone().into() });
        let center = match &self.title_edit {
            Some(input) => div().w(px(340.0)).child(Input::new(input)).into_any_element(),
            None => div()
                .id("title")
                .max_w(px(340.0))
                .px_1()
                .truncate()
                .font_family(crate::theme::TITLE_FONT)
                .text_base()
                .text_color(crate::theme::ink())
                .when(self.document.is_some(), |t| {
                    t.cursor_text().tooltip(crate::icons::tip("Double-click to rename")).on_mouse_down(gpui::MouseButton::Left, cx.listener(|this, event: &gpui::MouseDownEvent, window, cx| {
                        if event.click_count == 2 {
                            this.rename_title(window, cx);
                        }
                    }))
                })
                .child(title)
                .into_any_element(),
        };
        div()
            .relative()
            .h(px(TOOLBAR_HEIGHT))
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_end()
            .gap_1()
            // Room for the macOS window buttons.
            .pl(px(if cfg!(target_os = "macos") { 84.0 } else { 14.0 }))
            .pr(px(14.0))
            // The bar takes the desk's color, so bar and desk read as one surface.
            .bg(crate::theme::desk_fill())
            .child(div().absolute().left_0().right_0().top_0().bottom_0().flex().items_center().justify_center().child(center))
            .when_some(self.update_ready.clone(), |bar, version| {
                bar.child(div().text_xs().text_color(crate::theme::ink_muted()).child(format!("Underleaf {version} is ready")))
                    .child(button("Restart", cx.listener(|this, _, _, _| {
                        this.flush();
                        crate::update::restart();
                    })))
            })
            // Only a failed save is worth a word: every other save is silent, as in main.
            .when(self.save_status.starts_with("Not saved"), |bar| bar.child(div().text_xs().text_color(gpui::rgb(0xb42318)).child(self.save_status.clone())))
            .when(self.document.is_some(), |bar| bar.child(self.document_tools(cx)))
    }

    fn document_tools(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        div()
            .flex()
            .items_center()
            .gap(px(6.0))
            .child(icon_button("palette", "magnifying-glass", "Command palette", cx.listener(|this, _, window, cx| this.toggle_palette(window, cx))))
            .child(icon_button("history", "clock-counter-clockwise", "Version history", cx.listener(|_, _, window, cx| window.dispatch_action(Box::new(VersionHistory), cx))))
            .child(
                div()
                    .id("export")
                    .h(px(28.0))
                    .px_3()
                    .flex()
                    .items_center()
                    .gap(px(6.0))
                    .rounded_full()
                    .text_sm()
                    .bg(crate::theme::ink())
                    .text_color(crate::theme::surface_raised())
                    .hover(|style| style.opacity(0.9))
                    .tooltip(crate::icons::tip("Download a PDF or the Underleaf file"))
                    .on_click(cx.listener(|this, _, _, cx| this.open_download(cx)))
                    .child(crate::icons::icon("download-simple", crate::theme::surface_raised()))
                    .child("Download"),
            )
            .child(icon_button("sidebar", "sidebar-simple", if self.sidebar { "Hide panel" } else { "Show panel" }, cx.listener(|this, _, _, cx| {
                this.sidebar = !this.sidebar;
                cx.notify();
            })))
    }

    /// Puts a field in place of the title; Enter or leaving it keeps the name.
    fn rename_title(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let input = cx.new(|cx| InputState::new(window, cx).default_value(document.title.clone()));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::PressEnter { .. } | InputEvent::Blur => this.commit_title(window, cx),
            _ => {}
        })
        .detach();
        input.update(cx, |input, cx| {
            input.focus(window, cx);
            input.select_all(window, cx);
        });
        self.title_edit = Some(input);
        cx.notify();
    }

    fn commit_title(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(input) = self.title_edit.take() else { return };
        let next = input.read(cx).value().trim().to_string();
        window.focus(&self.focus, cx);
        if !next.is_empty() && self.document.as_ref().is_some_and(|d| d.title != next) {
            window.set_window_title(&next);
            self.edit(cx, move |_, d| {
                d.value["title"] = serde_json::Value::String(next.clone());
                d.title = next;
                let _ = d.relayout(None);
            });
        }
        cx.notify();
    }

    /// Text tools for the caret: its block's style and the marks.
    fn text_tools(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let document = self.document.as_ref()?;
        self.editor.caret.as_ref()?;
        let style = self.editor.style(document);
        let styles = editing::STYLES.iter().map(|(kind, label)| {
            let kind = *kind;
            toggle(label, style.as_deref() == Some(kind), cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.set_style(d, kind))))
        });
        let marks = [("Bold", "bold"), ("Italic", "italic"), ("Underline", "underline")].map(|(label, mark)| {
            toggle(label, self.editor.mark_active(document, mark), cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, mark))))
        });
        let list = self.editor.list(document);
        let lists = editing::LISTS.iter().map(|(kind, label)| {
            let kind = *kind;
            toggle(label, list.as_deref() == Some(kind), cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_list(d, kind))))
        });
        let checked = self.editor.caret.as_ref().and_then(|c| editing::block(&document.value, &c.block)).and_then(|b| b.get("checked")).and_then(serde_json::Value::as_bool);
        Some(
            div()
                .flex()
                .flex_col()
                .gap_2()
                .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child("Text"))
                .when(style.is_some(), |tools| tools.child(setting("Style", choice_grid(3, styles))))
                .child(setting("Marks", choice_grid(3, marks)))
                .when(style.is_some(), |tools| {
                    let done = checked.map(|checked| toggle("Done", checked, cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.toggle_checked(d)))));
                    tools.child(setting("List", choice_grid(3, lists).children(done)))
                }),
        )
    }

    fn sidebar(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let insert_tab = (self.tab == Tab::Insert).then(|| self.insert_tab(cx));
        let block_tab = (self.tab == Tab::Block).then(|| self.block_tab(window, cx));
        let settings = (self.tab == Tab::Document).then(|| self.document_settings(window, cx)).flatten();
        let info = self.document.as_ref().filter(|_| self.tab == Tab::Info).map(|d| {
            let s = crate::stats::stats(&d.value["content"]);
            let mut lines = vec![
                ("Words", crate::stats::grouped(s.words)),
                ("Characters", crate::stats::grouped(s.characters)),
                ("Reading time", if s.reading_minutes == 0 { "—".to_string() } else { format!("{} min", s.reading_minutes) }),
                ("Headings", s.headings.to_string()),
                ("Figures", s.figures.to_string()),
                ("Tables", s.tables.to_string()),
                ("Equations", s.equations.to_string()),
            ];
            if std::env::var_os("UNDERLEAF_TYPST_TIMING").is_some() {
                lines.push(("Last layout", format!("{:.1} ms", d.layout_ms)));
                lines.push(("Window ready", format!("{:.0} ms", self.opened_ms)));
            }
            lines
        });
        let agent_tab = self.tab == Tab::Agent;
        div()
            .relative()
            .w(px(SIDEBAR_WIDTH))
            .h_full()
            .flex_shrink_0()
            .border_l_1()
            .border_color(crate::theme::line())
            .bg(crate::theme::desk_fill())
            .child(
                div()
                    .id("side-panel")
                    .size_full()
                    .flex()
                    .flex_col()
                    // The Agent tab scrolls its conversation and keeps the composer at the bottom.
                    .when(!agent_tab, |s| s.overflow_y_scroll().gap_2().p_4())
                    .child(
                        div()
                            .flex()
                            .flex_shrink_0()
                            .p(px(2.0))
                            .when(agent_tab, |row| row.mx_4().mt_4())
                            .mb_2()
                            .rounded_full()
                            .bg(crate::theme::hover())
                            .children([("Agent", Tab::Agent), ("Insert", Tab::Insert), ("Block", Tab::Block), ("Document", Tab::Document), ("Info", Tab::Info)].map(|(label, tab)| {
                                toggle(label, self.tab == tab, cx.listener(move |this, _, _, cx| {
                                    this.tab = tab;
                                    cx.notify();
                                }))
                                .flex_grow(1.0)
                                .px_2()
                                .when(self.tab == tab, |t| t.bg(crate::theme::segment()).text_color(crate::theme::ink()).shadow_sm())
                            })),
                    )
                    .when(agent_tab, |column| column.child(div().flex_1().min_h_0().child(self.agent.clone())))
                    .children(insert_tab)
                    .children(block_tab)
                    .when(self.tab == Tab::Document, |column| column.children(settings))
                    .when(self.tab == Tab::Info, |column| {
                        // As main's Info tab: Length, Contents, then the document itself.
                        let lines = info.unwrap_or_default();
                        let stat = |(label, value): (&'static str, String)| {
                            div().min_h(px(28.0)).px_1().flex().items_center().justify_between().text_size(px(13.0)).child(div().text_color(crate::theme::ink_soft()).child(label)).child(div().text_color(crate::theme::ink_muted()).child(value))
                        };
                        let section = |title: &'static str| div().pt_2().pb_1().px_1().text_size(px(13.0)).font_weight(gpui::FontWeight::SEMIBOLD).child(title);
                        let status = match self.document.as_ref() {
                            Some(d) if self.save_status.starts_with("Not saved") || d.dirty() => if self.saving { "Saving…" } else if self.save_status.starts_with("Not saved") { "Not saved" } else { "Unsaved changes" },
                            _ => "Saved",
                        };
                        let mut lines = lines.into_iter();
                        column
                            .child(section("Length"))
                            .children(lines.by_ref().take(3).map(stat))
                            .child(section("Contents"))
                            .children(lines.by_ref().take(4).map(stat))
                            .child(section("Document"))
                            .child(stat(("Pages", self.document.as_ref().map_or(0, |d| d.pages.len()).to_string())))
                            .child(stat(("Status", status.to_string())))
                            .children(lines.map(stat))
                    }),
            )
    }
}

/// A pill that shows whether it is on.
fn toggle(label: &'static str, active: bool, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Stateful<gpui::Div> {
    div()
        .id(label)
        .h(px(26.0))
        .px_3()
        .flex()
        .items_center()
        .justify_center()
        .rounded_full()
        .text_xs()
        .min_w_0()
        .overflow_hidden()
        .whitespace_nowrap()
        .text_ellipsis()
        .when(active, |pill| pill.bg(rgba(0x2f6f_ec29)).text_color(crate::theme::brand_ink()))
        .when(!active, |pill| pill.hover(|style| style.bg(crate::theme::hover())))
        .active(|style| style.bg(crate::theme::pressed()))
        .on_click(on_click)
        .child(label)
}

type Publishing = serde_json::Map<String, serde_json::Value>;

/// A click that changes the document's publishing settings.
fn publish(cx: &mut Context<Viewer>, change: impl Fn(&Publishing) -> Publishing + 'static) -> impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static {
    cx.listener(move |this, _: &gpui::ClickEvent, _, cx| this.edit(cx, |e, d| e.set_publishing(d, |p| change(p))))
}

/// A labelled row of settings.
fn setting(label: &'static str, control: impl IntoElement) -> impl IntoElement {
    div().flex().flex_col().gap_1().child(div().text_xs().text_color(crate::theme::ink_soft()).child(label)).child(control)
}

/// A group of switches, one per row.
fn pills(items: impl IntoIterator<Item = impl IntoElement>) -> gpui::Div {
    div().flex().flex_col().children(items)
}

/// Choices in even columns, so rows line up instead of wrapping raggedly.
fn choice_grid(columns: u16, items: impl IntoIterator<Item = impl IntoElement>) -> gpui::Div {
    div().grid().grid_cols(columns).gap(px(2.0)).p(px(2.0)).rounded(px(15.0)).bg(crate::theme::hover()).children(items)
}

impl Viewer {
    /// Choices for one setting: an even grid, or, for a long list of long names (typefaces,
    /// citation styles), a drop-down showing the current one.
    fn choices(&self, key: &'static str, columns: u16, current: SharedString, items: Vec<impl IntoElement + Styled + 'static>, cx: &mut Context<Self>) -> gpui::AnyElement {
        if columns > 1 || items.len() <= 4 {
            return choice_grid(columns, items).into_any_element();
        }
        let open = self.open_select == Some(key);
        let field = div()
            .id(key)
            .h(px(30.0))
            .px_3()
            .flex()
            .items_center()
            .justify_between()
            .rounded(px(8.0))
            .text_xs()
            .bg(crate::theme::surface_raised())
            .border_1()
            .border_color(if open { crate::theme::line_strong() } else { crate::theme::line() })
            .hover(|s| s.border_color(crate::theme::line_strong()))
            .on_click(cx.listener(move |this, _, _, cx| {
                // Opens it; a click outside the list or a pick closes it.
                this.open_select = Some(key);
                cx.notify();
            }))
            .child(current)
            .child(crate::icons::icon("caret-down", crate::theme::ink_muted()).size(px(12.0)));
        let menu = open.then(|| {
            gpui::deferred(
                div()
                    .id((key, 1usize))
                    .absolute()
                    .top(px(34.0))
                    .left_0()
                    .right_0()
                    .max_h(px(320.0))
                    .overflow_y_scroll()
                    .p_1()
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .rounded(px(10.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .occlude()
                    .on_mouse_down_out(cx.listener(move |this, _, _, cx| {
                        if this.open_select == Some(key) {
                            this.open_select = None;
                            cx.notify();
                        }
                    }))
                    // A pick closes the list.
                    .on_mouse_up(gpui::MouseButton::Left, cx.listener(|this, _, _, cx| {
                        this.open_select = None;
                        cx.notify();
                    }))
                    .children(items.into_iter().map(|item| item.justify_start().rounded(px(6.0)).h(px(28.0)))),
            )
            .with_priority(1)
        });
        div().relative().child(field).children(menu).into_any_element()
    }
}

/// An on/off setting: its name, and a switch at the end of the row.
fn switch_row(label: &'static str, on: bool, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Stateful<gpui::Div> {
    let track = div()
        .w(px(30.0))
        .h(px(18.0))
        .p(px(2.0))
        .flex()
        .rounded_full()
        .bg(if on { crate::theme::brand() } else { crate::theme::line_strong() })
        .when(on, |t| t.justify_end())
        .child(div().size(px(14.0)).rounded_full().bg(gpui::rgb(0xffffff)).shadow_sm());
    div()
        .id(label)
        .h(px(30.0))
        // The label lines up with the labels above; the hover fill reaches past it.
        .mx(px(-6.0))
        .px(px(6.0))
        .flex()
        .items_center()
        .justify_between()
        .rounded(px(6.0))
        .text_xs()
        .hover(|s| s.bg(crate::theme::hover()))
        .on_click(on_click)
        .child(label)
        .child(track)
}

/// A switch on its own (Settings rows, the agents list).
pub(crate) fn switch(id: SharedString, on: bool, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Stateful<gpui::Div> {
    div()
        .id(id)
        .flex_shrink_0()
        .w(px(30.0))
        .h(px(18.0))
        .p(px(2.0))
        .flex()
        .rounded_full()
        .bg(if on { crate::theme::brand() } else { crate::theme::line_strong() })
        .when(on, |t| t.justify_end())
        .on_click(on_click)
        .child(div().size(px(14.0)).rounded_full().bg(gpui::rgb(0xffffff)).shadow_sm())
}

/// Rows on a faint inset, as a macOS settings pane groups them.
pub(crate) fn group(content: impl IntoElement) -> gpui::Div {
    div().px_3().rounded(px(8.0)).bg(crate::theme::surface_raised()).border_1().border_color(crate::theme::line()).child(content)
}

/// A number with a step down and a step up, as one control.
fn stepper(id: &'static str, value: String, down: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static, up: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Div {
    let step = |id: (&'static str, usize), icon: &'static str, f: Box<dyn Fn(&gpui::ClickEvent, &mut Window, &mut App)>| {
        div()
            .id(id)
            .size(px(26.0))
            .flex()
            .items_center()
            .justify_center()
            .rounded_full()
            .hover(|s| s.bg(crate::theme::surface_raised()))
            .on_click(move |e, w, cx| f(e, w, cx))
            .child(crate::icons::icon(icon, crate::theme::ink()).size(px(14.0)))
    };
    div()
        .flex()
        .items_center()
        .w(px(132.0))
        .p(px(2.0))
        .rounded_full()
        .bg(crate::theme::hover())
        .child(step((id, 0), "minus", Box::new(down)))
        .child(div().flex_1().text_xs().text_center().child(value))
        .child(step((id, 1), "plus", Box::new(up)))
}

/// How many columns of choices fit the sidebar: as many as the longest label allows,
/// then the count that leaves the fewest empty cells (four choices make two rows of two, not three and one).
fn cols_for<'a>(labels: impl Iterator<Item = &'a str>) -> u16 {
    let lengths: Vec<usize> = labels.map(|l| l.chars().count()).collect();
    let cap: u16 = match lengths.iter().copied().max().unwrap_or(0) {
        0..=6 => 4,
        7..=10 => 3,
        11..=16 => 2,
        _ => 1,
    };
    let n = lengths.len().max(1) as u16;
    (1..=cap.min(n)).rev().min_by_key(|c| (n.div_ceil(*c) * c - n, n.div_ceil(*c))).unwrap_or(1)
}

fn button(label: &'static str, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> impl IntoElement {
    div()
        .id(label)
        .h(px(28.0))
        .min_w(px(28.0))
        .px_2()
        .flex()
        .items_center()
        .justify_center()
        .rounded_full()
        .text_sm()
        .hover(|style| style.bg(crate::theme::hover()))
        .active(|style| style.bg(crate::theme::pressed()))
        .on_click(on_click)
        .child(label)
}

/// A block in the Insert tab: its icon and name, as the web editor lists them.
fn insert_tile(label: &'static str, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Stateful<gpui::Div> {
    div()
        .id(label)
        .h(px(30.0))
        .px_2()
        .flex()
        .items_center()
        .gap_2()
        .rounded(px(6.0))
        .text_xs()
        .whitespace_nowrap()
        .overflow_hidden()
        .hover(|style| style.bg(crate::theme::hover()))
        .active(|style| style.bg(crate::theme::pressed()))
        .on_click(on_click)
        .child(crate::icons::icon(crate::inserts::icon_for(label), crate::theme::ink_soft()))
        .child(label)
}

/// A toolbar button drawn as an icon, named on hover.
fn icon_button(id: &'static str, icon: &'static str, tip: &'static str, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> gpui::Stateful<gpui::Div> {
    div()
        .id(id)
        .size(px(28.0))
        .flex()
        .items_center()
        .justify_center()
        .rounded_full()
        .hover(|style| style.bg(crate::theme::hover()))
        .active(|style| style.bg(crate::theme::pressed()))
        .tooltip(crate::icons::tip(tip))
        .on_click(on_click)
        .child(crate::icons::icon(icon, crate::theme::ink()))
}

impl Focusable for Viewer {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Viewer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.sync_source(window, cx);
        self.fit_desk(window);
        self.follow_caret(window, cx);
        let this: Entity<Self> = cx.entity();
        let dock = self.dock(cx);
        let floating_outline = self.floating_outline(cx);
        self.tour_check(cx);
        let coach = self.coach_card(window, cx);
        let viewer = cx.entity().downgrade();
        let desk = div()
            .id("desk")
            .on_drop(cx.listener(|this, paths: &gpui::ExternalPaths, window, cx| this.drop_files(paths, window, cx)))
            .on_drag_move(cx.listener(|this, event: &gpui::DragMoveEvent<block_drag::DraggedBlock>, _, cx| this.drag_moved(event.event.position, cx)))
            .on_drop(cx.listener(|this, dragged: &block_drag::DraggedBlock, window, cx| this.drop_block(dragged, window, cx)))
            .drag_over::<gpui::ExternalPaths>(|style, _, _, _| style.bg(crate::theme::hover()))
            .relative()
            .flex_1()
            .h_full()
            .bg(crate::theme::desk_fill())
            .on_scroll(cx.listener(Self::on_scroll))
            .child(match &self.error {
                Some(error) => div().p_6().text_sm().child(error.clone()).into_any_element(),
                None => list(self.list.clone(), move |index, window, cx| {
                    this.update(cx, |this, cx| this.render_page(index, window, cx))
                })
                .size_full()
                .into_any_element(),
            })
            .children(dock)
            .children(self.document.is_some().then(|| self.zoom_control(cx)))
            .children(self.find_bar(cx))
            .children(floating_outline)
            .children(coach)
            .context_menu(move |menu, window, cx| block_menu::context_menu(menu, viewer.clone(), window, cx));
        div()
            .key_context("Viewer")
            .track_focus(&self.focus)
            .capture_any_mouse_down(cx.listener(|this, event: &MouseDownEvent, window, cx| {
                crate::input_log::log(format!(
                    "mouse down {:?} at {:?} first_mouse={} editor_focused={} in_editor={} window_active={}",
                    event.button, event.position, event.first_mouse, this.focus.is_focused(window), this.focus.contains_focused(window, cx), window.is_window_active()
                ));
            }))
            .capture_key_down(cx.listener(|this, event: &gpui::KeyDownEvent, window, cx| {
                crate::input_log::log(format!("key {:?} editor_focused={} in_editor={} caret={:?}", event.keystroke.key, this.focus.is_focused(window), this.focus.contains_focused(window, cx), this.editor.caret_pos()));
            }))
            .on_action(cx.listener(|this, _: &ZoomIn, _, cx| this.set_zoom_step(this.zoom_step + 1, cx)))
            .on_action(cx.listener(|this, _: &ZoomOut, _, cx| this.set_zoom_step(this.zoom_step.saturating_sub(1), cx)))
            .on_action(cx.listener(|this, _: &ZoomReset, _, cx| this.set_zoom_step(5, cx)))
            .on_action(cx.listener(|this, _: &ZoomFit, _, cx| this.set_zoom_step(5, cx)))
            .on_action(cx.listener(|this, _: &FindReplace, window, cx| this.find_replace(window, cx)))
            .on_action(cx.listener(|this, _: &DuplicateBlock, _, cx| {
                if let Some(id) = this.caret_top_block() {
                    this.duplicate_block(&id, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &MoveBlockUp, _, cx| {
                if let Some(id) = this.caret_top_block() {
                    this.move_block(&id, false, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &MoveBlockDown, _, cx| {
                if let Some(id) = this.caret_top_block() {
                    this.move_block(&id, true, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &Reload, window, cx| {
                // View > Reload: the file as it is on disk, after saving what's here.
                if let Some(path) = this.path().map(std::path::Path::to_path_buf) {
                    this.load(path, window);
                    this.follow_layout(cx);
                    cx.notify();
                }
            }))
            .on_action(cx.listener(|this, _: &Backspace, _, cx| this.edit(cx, |e, d| e.backspace(d))))
            .on_action(cx.listener(|this, _: &Delete, _, cx| this.edit(cx, |e, d| e.delete(d))))
            .on_action(cx.listener(|this, _: &Left, _, cx| this.edit(cx, |e, d| e.horizontal(d, false, false))))
            .on_action(cx.listener(|this, _: &Right, _, cx| this.edit(cx, |e, d| e.horizontal(d, true, false))))
            .on_action(cx.listener(|this, _: &Up, _, cx| {
                if !this.slash_step(false, cx) && !this.palette_step(false, cx) {
                    this.edit(cx, |e, d| e.vertical(d, false, false));
                }
            }))
            .on_action(cx.listener(|this, _: &Down, _, cx| {
                if !this.slash_step(true, cx) && !this.palette_step(true, cx) {
                    this.edit(cx, |e, d| e.vertical(d, true, false));
                }
            }))
            .on_action(cx.listener(|this, _: &CommandPalette, window, cx| this.toggle_palette(window, cx)))
            .on_action(cx.listener(|this, _: &SelectLeft, _, cx| this.edit(cx, |e, d| e.horizontal(d, false, true))))
            .on_action(cx.listener(|this, _: &SelectRight, _, cx| this.edit(cx, |e, d| e.horizontal(d, true, true))))
            .on_action(cx.listener(|this, _: &SelectUp, _, cx| this.edit(cx, |e, d| e.vertical(d, false, true))))
            .on_action(cx.listener(|this, _: &SelectDown, _, cx| this.edit(cx, |e, d| e.vertical(d, true, true))))
            .on_action(cx.listener(|this, _: &LineStart, _, cx| this.edit(cx, |e, d| e.line_edge(d, false, false))))
            .on_action(cx.listener(|this, _: &LineEnd, _, cx| this.edit(cx, |e, d| e.line_edge(d, true, false))))
            .on_action(cx.listener(|this, _: &SelectLineStart, _, cx| this.edit(cx, |e, d| e.line_edge(d, false, true))))
            .on_action(cx.listener(|this, _: &SelectLineEnd, _, cx| this.edit(cx, |e, d| e.line_edge(d, true, true))))
            .on_action(cx.listener(|this, _: &SelectAll, _, cx| this.edit(cx, |e, d| e.select_all(d))))
            .on_action(cx.listener(|this, _: &Newline, window, cx| {
                if !this.slash_enter(window, cx) {
                    this.edit(cx, |e, d| e.newline(d));
                }
            }))
            .on_action(cx.listener(|this, _: &SoftBreak, _, cx| {
                this.edit(cx, |e, d| {
                    if let Some(at) = e.caret.as_ref().map(|c| c.offset) {
                        e.replace(d, at..at, "\n", false);
                    }
                })
            }))
            .on_action(cx.listener(|this, _: &Find, window, cx| this.toggle_find(window, cx)))
            .on_action(cx.listener(|this, _: &TakeTour, _, cx| this.take_tour(cx)))
            .on_action(cx.listener(|this, _: &FindByMeaning, window, cx| this.find_by_meaning(window, cx)))
            .on_action(cx.listener(|this, _: &FindNext, _, cx| this.find_step(true, cx)))
            .on_action(cx.listener(|this, _: &FindPrevious, _, cx| this.find_step(false, cx)))
            .on_action(cx.listener(|this, _: &ExportPdf, _, cx| this.open_download(cx)))
            .on_action(cx.listener(|this, _: &Print, _, cx| this.open_download(cx)))
            .on_action(cx.listener(|this, _: &InsertLink, window, cx| this.toggle_link(window, cx)))
            .on_action(cx.listener(|this, _: &PageBreak, _, cx| this.edit(cx, |e, d| e.page_break(d))))
            .on_action(cx.listener(|this, _: &Escape, window, cx| {
                if this.slash_close(cx) || this.close_refs(window, cx) {
                } else if this.selection_bar.menu.is_some() {
                    this.selection_bar.reset();
                    window.focus(&this.focus, cx);
                    cx.notify();
                } else if this.download.open {
                    this.close_download(cx);
                } else if this.history.open {
                    this.close_history(cx);
                } else if this.palette.open {
                    this.close_palette(window, cx);
                } else if this.link.open {
                    this.toggle_link(window, cx);
                } else if this.find.open {
                    this.toggle_find(window, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &ToggleOutline, _, cx| {
                if this.outline_fits {
                    this.outline = !this.outline;
                } else {
                    this.outline = true;
                    this.outline_float = !this.outline_float;
                }
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &Indent, _, cx| this.edit(cx, |e, d| {
                if !e.tab(d, false) {
                    e.indent(d, 1);
                }
            })))
            .on_action(cx.listener(|this, _: &Outdent, _, cx| this.edit(cx, |e, d| {
                if !e.tab(d, true) {
                    e.indent(d, -1);
                }
            })))
            .on_action(cx.listener(|this, _: &WordLeft, _, cx| this.edit(cx, |e, d| e.word(d, false, false))))
            .on_action(cx.listener(|this, _: &WordRight, _, cx| this.edit(cx, |e, d| e.word(d, true, false))))
            .on_action(cx.listener(|this, _: &SelectWordLeft, _, cx| this.edit(cx, |e, d| e.word(d, false, true))))
            .on_action(cx.listener(|this, _: &SelectWordRight, _, cx| this.edit(cx, |e, d| e.word(d, true, true))))
            .on_action(cx.listener(|this, _: &ToggleBold, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "bold"))))
            .on_action(cx.listener(|this, _: &ToggleItalic, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "italic"))))
            .on_action(cx.listener(|this, _: &ToggleUnderline, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "underline"))))
            .on_action(cx.listener(|this, _: &Save, _, cx| {
                this.save_timer = None;
                this.save_now(cx);
            }))
            .on_action(cx.listener(|this, _: &CloseWindow, window, _| {
                this.flush();
                window.remove_window();
            }))
            .on_action(cx.listener(|this, _: &ToggleStrikethrough, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "strikethrough"))))
            .on_action(cx.listener(|this, _: &ToggleCode, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "code"))))
            .on_action(cx.listener(|this, _: &ToggleSubscript, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "subscript"))))
            .on_action(cx.listener(|this, _: &ToggleSuperscript, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "superscript"))))
            .on_action(cx.listener(|this, _: &ToggleHighlight, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, "highlight"))))
            .on_action(cx.listener(|this, _: &Copy, _, cx| this.copy(false, cx)))
            .on_action(cx.listener(|this, _: &Cut, _, cx| this.copy(true, cx)))
            .on_action(cx.listener(|this, _: &Paste, _, cx| this.paste(cx)))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _: &MouseUpEvent, _, _| this.dragging = false))
            .on_action(cx.listener(|this, _: &Undo, _, cx| this.edit(cx, |e, d| e.undo(d))))
            .on_action(cx.listener(|this, _: &Redo, _, cx| this.edit(cx, |e, d| e.redo(d))))
            .on_action(cx.listener(|this, _: &VersionHistory, _, cx| this.open_history(cx)))
            .on_action(cx.listener(|this, _: &ToggleSidebar, _, cx| {
                this.sidebar = !this.sidebar;
                cx.notify();
            }))
            .relative()
            .size_full()
            .flex()
            .flex_col()
            .bg(crate::theme::desk_fill())
            .text_color(crate::theme::ink())
            .child({
                // Text input (typing and input methods) goes to the caret while the window has focus.
                let entity = cx.entity();
                let focus = self.focus.clone();
                canvas(|_, _, _| {}, move |bounds, _, window, cx| {
                    window.handle_input(&focus, ElementInputHandler::new(bounds, entity), cx);
                })
                .absolute()
                .size_0()
            })
            .child(self.toolbar(cx))
            .when(self.document.is_some() || self.error.is_some(), |window| window.children(self.link_bar(cx)))
            .when(self.document.is_some() || self.error.is_some(), |root| root.child(
                div()
                    .flex_1()
                    .min_h_0()
                    .flex()
                    .flex_row()
                    .children(self.outline(cx))
                    .child(desk)
                    .when(self.sidebar, |row| row.child(self.sidebar(window, cx))),
            ))
            .children(self.slash_menu(cx))
            .children(self.selection_bar(cx))
            .children(self.refs_picker(cx))
            .children(self.handle_menu_layer())
            .children(self.history_dialog(cx))
            .children(self.download_dialog(cx))
            .children(self.palette_view(cx))
    }
}

impl EntityInputHandler for Viewer {
    fn text_for_range(&mut self, range: Range<usize>, adjusted: &mut Option<Range<usize>>, _: &mut Window, _: &mut Context<Self>) -> Option<String> {
        let caret = self.editor.caret.as_ref()?;
        let text = editing::block_text(&self.document.as_ref()?.value, &caret.block)?;
        let length = editing::utf16_len(&text);
        let range = range.start.min(length)..range.end.min(length);
        adjusted.replace(range.clone());
        Some(text[editing::byte_offset(&text, range.start)..editing::byte_offset(&text, range.end)].to_string())
    }

    fn selected_text_range(&mut self, _: bool, _: &mut Window, _: &mut Context<Self>) -> Option<UTF16Selection> {
        let caret = self.editor.caret.as_ref()?;
        if let Some((range, reversed)) = self.document.as_ref().and_then(|d| self.editor.selection_in_block(d)) {
            return Some(UTF16Selection { range, reversed });
        }
        Some(UTF16Selection { range: caret.offset..caret.offset, reversed: false })
    }

    fn marked_text_range(&self, _: &mut Window, _: &mut Context<Self>) -> Option<Range<usize>> {
        self.editor.caret.as_ref()?.marked.clone()
    }

    fn unmark_text(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if let Some(caret) = self.editor.caret.as_mut() {
            caret.marked = None;
        }
        cx.notify();
    }

    fn replace_text_in_range(&mut self, range: Option<Range<usize>>, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        crate::input_log::log(format!("text input {:?} caret={:?}", text.escape_debug().to_string(), self.editor.caret_pos()));
        // macOS's input system can hand Return in as text ("\r" or "\n") instead of a key press:
        // it starts a new block, as the Return key does, never a stray control character.
        if !text.is_empty() && text.chars().all(|c| c == '\r' || c == '\n') {
            if !self.slash_enter(window, cx) {
                self.edit(cx, |e, d| e.newline(d));
            }
            return;
        }
        let cleaned: String = text.chars().filter(|c| !c.is_control() || *c == '\t').collect();
        let text = cleaned.as_str();
        if text.is_empty() {
            return;
        }
        let Some(caret) = self.editor.caret.clone() else { return };
        let range = range.or(caret.marked.clone()).unwrap_or(caret.offset..caret.offset);
        self.edit(cx, |editor, document| {
            editor.replace(document, range, text, false);
        });
        self.follow_slash(text);
        self.follow_refs(text, window, cx);
        cx.notify();
    }

    fn replace_and_mark_text_in_range(&mut self, range: Option<Range<usize>>, text: &str, _selected: Option<Range<usize>>, _: &mut Window, cx: &mut Context<Self>) {
        let Some(caret) = self.editor.caret.clone() else { return };
        let range = range.or(caret.marked.clone()).unwrap_or(caret.offset..caret.offset);
        self.edit(cx, |editor, document| {
            editor.replace(document, range, text, true);
        });
    }

    fn bounds_for_range(&mut self, _: Range<usize>, _: Bounds<Pixels>, _: &mut Window, _: &mut Context<Self>) -> Option<Bounds<Pixels>> {
        self.caret_bounds()
    }

    fn character_index_for_point(&mut self, point: gpui::Point<Pixels>, _: &mut Window, _: &mut Context<Self>) -> Option<usize> {
        let caret = self.editor.caret.as_ref()?;
        let (page, bounds) = self.page_bounds.borrow().iter().find(|(_, b)| b.contains(&point)).map(|(p, b)| (*p, *b))?;
        let scale = PX_PER_PT * self.zoom();
        let (x, y) = ((point.x - bounds.left()).as_f32() / scale, (point.y - bounds.top()).as_f32() / scale);
        let (block, offset) = self.document.as_ref()?.geometry.hit_test(page + 1, x as f64, y as f64)?;
        (block == caret.block).then_some(offset)
    }
}

#[cfg(test)]
mod layout_tests {
    #[test]
    fn choices_fill_their_rows() {
        let cols = |labels: &[&str]| super::cols_for(labels.iter().copied());
        assert_eq!(cols(&["¼", "½", "¾", "Full"]), 4);
        assert_eq!(cols(&["Tight", "Normal", "Relaxed", "Double"]), 2);
        assert_eq!(cols(&["Info", "Warning", "Tip", "Note", "Success", "Error"]), 3);
        assert_eq!(cols(&["Less", "Normal", "More"]), 3);
        assert_eq!(cols(&["Chicago (author-date)", "APA"]), 1);
    }
}
