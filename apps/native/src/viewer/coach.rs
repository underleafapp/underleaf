//! The tour's coach: Chipi in a card on the desk with the current quest (`crate::tour`), as the web
//! editor's `TourCoach`. Progress is kept in <data dir>/Underleaf/tour.json.

use std::time::Duration;

use gpui::{Context, Window, div, prelude::*, px};

use super::{Tab, Viewer, button};
use crate::chipi::{Chipi, Look, Mood};
use crate::tour::{self, QUESTS, Snapshot};

#[derive(Default, serde::Serialize, serde::Deserialize)]
struct Progress {
    #[serde(default)]
    finished: Vec<String>,
    /// Ended or finished: the tour is offered again only from the command palette.
    #[serde(default)]
    closed: bool,
}

impl Progress {
    fn file() -> std::path::PathBuf {
        crate::home::user_data_dir().join("tour.json")
    }

    fn load() -> Progress {
        std::fs::read(Self::file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    fn save(&self) {
        let _ = std::fs::create_dir_all(crate::home::user_data_dir());
        let _ = std::fs::write(Self::file(), serde_json::to_vec_pretty(self).unwrap_or_default());
    }
}

pub struct Coach {
    progress: Progress,
    /// The snapshot taken when the current quest began.
    start: Option<Snapshot>,
    /// The cheer for the quest just done, shown for a moment before the next one.
    cheer: Option<&'static str>,
    hint: bool,
    chipi: Chipi,
    pub exports: usize,
    /// The first-run welcome is done (the tour waits for it).
    welcomed: bool,
}

impl Default for Coach {
    fn default() -> Coach {
        let mut chipi = Chipi::default();
        chipi.set_mood(Mood::Wave);
        Coach { progress: Progress::load(), start: None, cheer: None, hint: false, chipi, exports: 0, welcomed: false }
    }
}

impl Viewer {
    fn tour_snapshot(&self) -> Option<Snapshot> {
        let document = self.document.as_ref()?;
        Some(Snapshot {
            agent_tab: self.sidebar && self.tab == Tab::Agent,
            palette_open: self.palette.open,
            exports: self.coach.exports,
            ..tour::measure(&document.value)
        })
    }

    fn tour_active(&mut self) -> bool {
        // After the welcome, on a document, until it is ended.
        if self.document.is_none() || self.coach.progress.closed {
            return false;
        }
        if !self.coach.welcomed {
            self.coach.welcomed = crate::home::Profile::load().welcomed;
        }
        self.coach.welcomed
    }

    /// Notices a finished quest; called as the window draws.
    pub(super) fn tour_check(&mut self, cx: &mut Context<Self>) {
        if !self.tour_active() || self.coach.cheer.is_some() {
            return;
        }
        let Some((_, quest)) = tour::current(&self.coach.progress.finished) else { return };
        let Some(now) = self.tour_snapshot() else { return };
        let Some(start) = &self.coach.start else {
            self.coach.start = Some(now);
            return;
        };
        if !(quest.done)(&now, start) {
            return;
        }
        self.coach.progress.finished.push(quest.id.to_string());
        self.coach.progress.save();
        self.coach.cheer = Some(quest.cheer);
        self.coach.hint = false;
        self.coach.chipi.cheer();
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(2600)).await;
            let _ = this.update(cx, |this, cx| {
                this.coach.cheer = None;
                this.coach.start = None;
                this.coach.chipi.set_mood(Mood::Idle);
                cx.notify();
            });
        })
        .detach();
    }

    /// Starts the tour again from the first quest (command palette: Take the tour).
    pub(super) fn take_tour(&mut self, cx: &mut Context<Self>) {
        self.coach.progress = Progress::default();
        self.coach.progress.save();
        self.coach.start = None;
        self.coach.cheer = None;
        self.coach.chipi.set_mood(Mood::Wave);
        cx.notify();
    }

    fn end_tour(&mut self, cx: &mut Context<Self>) {
        self.coach.progress.closed = true;
        self.coach.progress.save();
        cx.notify();
    }

    fn skip_quest(&mut self, cx: &mut Context<Self>) {
        if let Some((_, quest)) = tour::current(&self.coach.progress.finished) {
            self.coach.progress.finished.push(quest.id.to_string());
            self.coach.progress.save();
        }
        self.coach.start = None;
        self.coach.hint = false;
        cx.notify();
    }

    pub(super) fn coach_card(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<gpui::AnyElement> {
        if !self.tour_active() {
            return None;
        }
        let current = tour::current(&self.coach.progress.finished);
        let chipi = self.coach.chipi.render(Look::new(52.0), window, cx);
        let muted = crate::theme::ink_muted();
        let (step, title, body) = match (self.coach.cheer, current) {
            (Some(cheer), _) => (None, "Nice!", cheer),
            (None, Some((i, quest))) => (Some(i), quest.title, quest.prompt),
            (None, None) => (None, "That's the tour", "You know your way around now. Take it again any time from the command palette."),
        };
        let hint = (self.coach.hint && self.coach.cheer.is_none()).then(|| current.map(|(_, q)| q.hint)).flatten();
        let mut actions = div().flex().items_center().gap_1().mt_2();
        if self.coach.cheer.is_none() {
            if current.is_some() {
                if !self.coach.hint {
                    actions = actions.child(button("Show me", cx.listener(|this, _, _, cx| { this.coach.hint = true; cx.notify(); })));
                }
                actions = actions
                    .child(button("Skip", cx.listener(|this, _, _, cx| this.skip_quest(cx))))
                    .child(button("End tour", cx.listener(|this, _, _, cx| this.end_tour(cx))));
            } else {
                actions = actions.child(button("Done", cx.listener(|this, _, _, cx| this.end_tour(cx))));
            }
        }
        Some(
            div()
                .id("tour-coach")
                .absolute()
                .left_4()
                // Above the dock, which sits at the bottom of the desk.
                .bottom(px(84.0))
                .w(px(320.0))
                .p_3()
                .flex()
                .gap_3()
                .rounded_xl()
                .bg(crate::theme::surface_raised())
                .border_1()
                .border_color(crate::theme::line())
                .shadow_lg()
                .occlude()
                .child(div().flex_shrink_0().child(chipi))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .gap_1()
                        .children(step.map(|i| div().text_xs().text_color(muted).child(format!("Step {} of {}", i + 1, QUESTS.len()))))
                        .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(title))
                        .child(div().text_sm().text_color(crate::theme::ink_soft()).child(body))
                        .children(hint.map(|h| div().text_xs().text_color(muted).child(h)))
                        .child(actions),
                )
                .into_any_element(),
        )
    }
}
