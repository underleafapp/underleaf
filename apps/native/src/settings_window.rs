//! Settings in a window of its own, as main's `SettingsWindow`: a toolbar of tabs
//! under the title (General, AI agents, Help & support, About), then the pane.

use gpui::{Context, Entity, FocusHandle, IntoElement, Render, SharedString, Window, div, prelude::*, px};

use crate::prefs::{Material, Theme};
use crate::viewer::{group, switch};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Section {
    #[default]
    General,
    Agents,
    Help,
    About,
}

const SECTIONS: [(Section, &str, &str); 4] =
    [(Section::General, "General", "gear-six"), (Section::Agents, "AI agents", "robot"), (Section::Help, "Help & support", "lifebuoy"), (Section::About, "About", "info")];

/// Where Settings and the Help menu send people (main's `support-links.ts`).
pub const HELP_LINKS: [(&str, &str, &str); 4] = [
    ("Help center", "Guides for writing, styling and exporting.", "https://underleaf.xyz/help"),
    ("Contact support", "support@underleaf.xyz", "mailto:support@underleaf.xyz"),
    ("Report an issue", "Open an issue on GitHub.", "https://github.com/underleafapp/underleaf/issues"),
    ("Blog and release notes", "What is new in Underleaf.", "https://underleaf.xyz/blog"),
];
pub const LEGAL_LINKS: [(&str, &str, &str); 2] = [
    ("Privacy policy", "What Underleaf does and does not collect.", "https://underleaf.xyz/privacy"),
    ("Terms of service", "The terms for using Underleaf.", "https://underleaf.xyz/terms"),
];

pub struct SettingsWindow {
    section: Section,
    agents: Entity<crate::agent_setup::AgentSetup>,
    telemetry: Option<underleaf_editor::telemetry::Status>,
    focus: FocusHandle,
}

/// Settings and state shared with the command line and the MCP server (as the Tauri app keeps them).
fn config_dir() -> std::path::PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_CONFIG_DIR") {
        return dir.into();
    }
    dirs::home_dir().unwrap_or_else(std::env::temp_dir).join(".config").join("underleaf")
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

impl SettingsWindow {
    pub fn new(section: Section, window: &mut Window, cx: &mut Context<Self>) -> Self {
        crate::prefs::apply_theme(window, cx);
        let focus = cx.focus_handle();
        window.focus(&focus, cx);
        SettingsWindow {
            section,
            agents: cx.new(|cx| crate::agent_setup::AgentSetup::new(true, cx)),
            telemetry: Some(underleaf_editor::telemetry::status(&config_dir(), &env)),
            focus,
        }
    }

    pub fn show(&mut self, section: Section, cx: &mut Context<Self>) {
        self.section = section;
        cx.notify();
    }

    fn general(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let prefs = crate::prefs::get();
        let segmented = |id: &'static str, options: Vec<(&'static str, bool, Box<dyn Fn(&mut gpui::App)>)>| {
            div().flex().p(px(2.0)).rounded_full().bg(crate::theme::hover()).children(options.into_iter().enumerate().map(move |(i, (label, active, pick))| {
                div()
                    .id((id, i))
                    .flex_1()
                    .h(px(24.0))
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded_full()
                    .text_xs()
                    .when(active, |t| t.bg(crate::theme::segment()).shadow_sm())
                    .when(!active, |t| t.text_color(crate::theme::ink_soft()))
                    .on_click(move |_, _, cx| pick(cx))
                    .child(label)
            }))
        };
        let theme = |t: Theme| -> Box<dyn Fn(&mut gpui::App)> { Box::new(move |cx| crate::prefs::set(cx, |p| p.theme = t)) };
        let material = |m: Material| -> Box<dyn Fn(&mut gpui::App)> {
            Box::new(move |cx| {
                crate::prefs::set(cx, |p| p.material = m);
                // The editor windows take the new material at once.
                for handle in cx.windows() {
                    if handle.downcast::<crate::viewer::Viewer>().is_some() {
                        let _ = handle.update(cx, |_, window, _| crate::material::apply(window, m == Material::Translucent));
                    }
                }
            })
        };
        let mut rows = vec![row(
            "Appearance",
            Some("Light, dark, or follow the system."),
            segmented("theme", vec![("Light", prefs.theme == Theme::Light, theme(Theme::Light)), ("Dark", prefs.theme == Theme::Dark, theme(Theme::Dark)), ("Auto", prefs.theme == Theme::System, theme(Theme::System))]).into_any_element(),
        )];
        if crate::prefs::has_material() {
            rows.push(row(
                "Window",
                Some("Let the window pick up a little of your desktop."),
                segmented("material", vec![("Translucent", prefs.material == Material::Translucent, material(Material::Translucent)), ("Opaque", prefs.material == Material::Opaque, material(Material::Opaque))]).into_any_element(),
            ));
        }
        if let Some(status) = &self.telemetry {
            let (enabled, locked) = (status.enabled, status.locked);
            let hint = if locked {
                "Set by an environment variable (DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI) on this computer."
            } else {
                "Anonymous, and never your documents. Turning it back on takes effect the next time Underleaf starts."
            };
            let toggle = switch("analytics".into(), enabled, cx.listener(move |this, _, _, cx| {
                if locked {
                    return;
                }
                if let Ok(status) = underleaf_editor::telemetry::set_enabled(&config_dir(), !enabled, &env) {
                    this.telemetry = Some(status);
                }
                cx.notify();
            }))
            .when(locked, |s| s.opacity(0.5));
            rows.push(row("Usage analytics", Some(hint), div().flex().justify_end().child(toggle).into_any_element()));
        }
        group(div().flex().flex_col().children(rows.into_iter().enumerate().map(|(i, r)| r.when(i > 0, |r| r.border_t_1().border_color(crate::theme::line()))))).into_any_element()
    }

    fn pane(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        match self.section {
            Section::General => self.general(cx),
            Section::Agents => self.agents.clone().into_any_element(),
            Section::Help => links("help", &HELP_LINKS),
            Section::About => {
                let version = crate::update::version().map(|v| format!("Version {v}")).unwrap_or_else(|| "Desktop app".into());
                div()
                    .flex()
                    .flex_col()
                    .gap_4()
                    .child(group(row("Underleaf", Some("A local-first document editor. Your documents are files on this computer."), div().text_right().text_xs().text_color(crate::theme::ink_muted()).child(version).into_any_element())))
                    .child(links("legal", &LEGAL_LINKS))
                    .into_any_element()
            }
        }
    }
}

fn title_and_line(section: Section) -> (&'static str, &'static str) {
    match section {
        Section::General => ("General", "How Underleaf looks."),
        Section::Agents => ("AI agents", "Claude, Codex, Antigravity and OpenCode run on this computer. Turn off the ones you do not use. Underleaf never sees your sign-in."),
        Section::Help => ("Help & support", "Guides, answers and a way to reach us."),
        Section::About => ("About", "Version and legal."),
    }
}

fn row(title: &'static str, hint: Option<&'static str>, control: gpui::AnyElement) -> gpui::Div {
    div()
        .flex()
        .items_center()
        .justify_between()
        .gap_4()
        .py_2()
        .child(
            div()
                .min_w_0()
                .child(div().text_size(px(13.0)).child(title))
                .children(hint.map(|h| div().text_size(px(11.0)).line_height(px(15.0)).text_color(crate::theme::ink_muted()).child(h))),
        )
        .child(div().w(px(176.0)).flex_shrink_0().child(control))
}

fn links(id: &'static str, items: &[(&'static str, &'static str, &'static str)]) -> gpui::AnyElement {
    group(div().flex().flex_col().children(items.iter().enumerate().map(|(i, &(label, hint, href))| {
        div()
            .id((id, i))
            .flex()
            .items_center()
            .justify_between()
            .gap_4()
            .py_2()
            .when(i > 0, |r| r.border_t_1().border_color(crate::theme::line()))
            .cursor_pointer()
            .on_click(move |_, _, cx| cx.open_url(href))
            .child(div().min_w_0().child(div().text_size(px(13.0)).child(label)).child(div().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(hint)))
            .child(crate::icons::icon("arrow-square-out", crate::theme::ink_muted()))
    })))
    .into_any_element()
}

impl Render for SettingsWindow {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        window.set_window_title("Settings");
        let (title, line) = title_and_line(self.section);
        let tabs = SECTIONS.map(|(section, label, icon)| {
            let current = self.section == section;
            div()
                .id(label)
                .w(px(96.0))
                .px_2()
                .whitespace_nowrap()
                .py_1()
                .flex()
                .flex_col()
                .items_center()
                .gap(px(2.0))
                .rounded(px(6.0))
                .text_size(px(11.0))
                .when(current, |t| t.bg(crate::theme::hover()))
                .when(!current, |t| t.text_color(crate::theme::ink_muted()).hover(|s| s.text_color(crate::theme::ink())))
                .on_click(cx.listener(move |this, _, _, cx| this.show(section, cx)))
                .child(crate::icons::icon(icon, if current { crate::theme::ink() } else { crate::theme::ink_muted() }).size(px(22.0)))
                .child(label)
        });
        let pane = self.pane(cx);
        div()
            .track_focus(&self.focus)
            .key_context("Settings")
            .on_key_down(|event: &gpui::KeyDownEvent, window, _| {
                if event.keystroke.key == "escape" {
                    window.remove_window();
                }
            })
            .size_full()
            .flex()
            .flex_col()
            .text_color(crate::theme::ink())
            .child(
                div()
                    .flex_shrink_0()
                    .pt_3()
                    .pb_2()
                    .border_b_1()
                    .border_color(crate::theme::line())
                    .when(!crate::prefs::has_material(), |h| h.bg(crate::theme::desk()))
                    .child(div().text_center().text_size(px(13.0)).font_weight(gpui::FontWeight::SEMIBOLD).child(SharedString::from(title)))
                    .child(div().mt(px(6.0)).flex().justify_center().gap(px(2.0)).px_4().children(tabs)),
            )
            .child(
                div()
                    .id("pane")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .px_5()
                    .py_4()
                    .bg(crate::theme::surface())
                    .child(div().mb_3().px_1().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(line))
                    .child(pane),
            )
    }
}
