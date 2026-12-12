//! Chipi, drawn natively from the same numbers as the web build
//! (`src/features/chipi/chipi-spec.ts`, `docs/chipi.md`). All sizes are
//! fractions of `s`, the body's side. Frames are only requested while
//! something moves (an entrance, a hop, a wave, a blink, thinking); between
//! blinks the owner wakes on a timer, so an idle Chipi costs nothing.

use std::time::{Duration, Instant};

use gpui::{App, Context, Hsla, PathBuilder, Rgba, Task, Window, canvas, div, linear_color_stop, linear_gradient, point, prelude::*, px, rgb, rgba};

// CHIPI_SHAPE
const RADIUS: f32 = 0.32;
const EYE: f32 = 0.13;
const EYE_HEIGHT: f32 = 1.75;
const EYE_GAP: f32 = 0.14;
const REACH: f32 = 0.085;
const CHEEK_X: f32 = 0.27;
const CHEEK_Y: f32 = 0.14;
const CHEEK_WIDTH: f32 = 0.12;
const CHEEK_HEIGHT: f32 = 0.07;
const CHEEK_OPACITY: f32 = 0.5;
const DETAIL_FROM: f32 = 32.0;

// CHIPI_MOTION
const BLINK_EVERY: (f32, f32) = (3.2, 7.0);
const BLINK_LENGTH: f32 = 0.18;
const SCAN_LENGTH: f32 = 0.7;
const HOP_HEIGHT: f32 = 0.18;
const HOP_SQUASH: f32 = 0.12;
const HOP_LENGTH: f32 = 0.55;
const SQUASH_LENGTH: f32 = 0.45;
const WAVE_ANGLES: [f32; 5] = [0.0, -10.0, 10.0, -6.0, 0.0];
const WAVE_LENGTH: f32 = 0.8;
const POP_LENGTH: f32 = 0.5;

pub const BRAND: u32 = 0x2f6fec;
const INK: u32 = 0x1f1f1f;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mood {
    Idle,
    Listening,
    Thinking,
    Happy,
    Sleepy,
    Wave,
}

enum Eyes {
    Open,
    Arc,
}

/// CHIPI_MOODS: eye shape, lid, and where the eyes look (in units of `reach`).
fn mood_spec(mood: Mood) -> (Eyes, f32, Option<(f32, f32)>) {
    match mood {
        Mood::Idle => (Eyes::Open, 1.0, Some((0.0, 0.0))),
        Mood::Listening => (Eyes::Open, 1.0, Some((0.45, 0.75))),
        Mood::Thinking => (Eyes::Open, 1.0, None),
        Mood::Happy | Mood::Wave => (Eyes::Arc, 1.0, Some((0.0, -0.3))),
        Mood::Sleepy => (Eyes::Open, 0.32, Some((0.0, 0.6))),
    }
}

/// One Chipi's moment-to-moment state, kept by the view that shows it.
pub struct Chipi {
    mood: Mood,
    since: Instant,
    born: Instant,
    next_blink: Instant,
    seed: u32,
    /// The timer that wakes the owner for the next blink, and when it fires.
    wake: Option<(Instant, Task<()>)>,
}

impl Default for Chipi {
    fn default() -> Self {
        let now = Instant::now();
        let mut chipi = Chipi { mood: Mood::Idle, since: now, born: now, next_blink: now, seed: 0x9e37_79b9, wake: None };
        chipi.schedule_blink(now);
        chipi
    }
}

/// Size and surroundings of one appearance.
#[derive(Clone, Copy)]
pub struct Look {
    pub size: f32,
    /// The ground shadow under it (stages).
    pub ground: bool,
    /// The warm brand light it stands in.
    pub glow: bool,
    /// Grows in on first show.
    pub pop: bool,
}

impl Look {
    pub fn new(size: f32) -> Look {
        Look { size, ground: false, glow: false, pop: false }
    }
    pub fn stage(size: f32) -> Look {
        Look { size, ground: true, glow: true, pop: true }
    }
}

fn ease_out(t: f32) -> f32 {
    1.0 - (1.0 - t).powi(3)
}

fn ease_in(t: f32) -> f32 {
    t.powi(3)
}

/// A damped spring settling from `from` to 1 over `length`: what the web's bouncy springs look like.
fn settle(from: f32, t: f32, length: f32) -> f32 {
    if t >= length {
        return 1.0;
    }
    let k = t / length;
    1.0 + (from - 1.0) * (-5.0 * k).exp() * (k * std::f32::consts::PI * 2.5).cos() * (1.0 - k)
}

impl Chipi {
    pub fn set_mood(&mut self, mood: Mood) {
        if self.mood != mood {
            self.mood = mood;
            self.since = Instant::now();
        }
    }

    /// Happy, hopping again even if it already was.
    pub fn cheer(&mut self) {
        self.mood = Mood::Happy;
        self.since = Instant::now();
    }

    pub fn mood(&self) -> Mood {
        self.mood
    }

    /// Starts the entrance again (it was hidden and shows anew).
    pub fn enter(&mut self) {
        self.born = Instant::now();
    }

    fn random(&mut self) -> f32 {
        // xorshift: blinks only need to look irregular.
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        (self.seed % 10_000) as f32 / 10_000.0
    }

    fn schedule_blink(&mut self, from: Instant) {
        let wait = BLINK_EVERY.0 + (BLINK_EVERY.1 - BLINK_EVERY.0) * self.random();
        self.next_blink = from + Duration::from_secs_f32(wait);
    }

    /// The pose now, and whether anything is still moving.
    fn pose(&mut self, look: Look, reduced: bool) -> (Pose, bool) {
        let now = Instant::now();
        let s = look.size;
        let t = now.duration_since(self.since).as_secs_f32();
        let (eyes, lid, gaze) = mood_spec(self.mood);
        let mut pose = Pose { lid, look: gaze.unwrap_or((0.0, -0.35)), arc: matches!(eyes, Eyes::Arc), lift: 0.0, sway: 0.0, sx: 1.0, sy: 1.0, scale: 1.0 };
        if reduced {
            return (pose, false);
        }
        let mut moving = false;
        // Blink: lid 1 → 0.1 → 1. Not while sleepy or with arc eyes.
        if now >= self.next_blink {
            let b = now.duration_since(self.next_blink).as_secs_f32();
            if b >= BLINK_LENGTH {
                self.schedule_blink(now);
            } else if !pose.arc && self.mood != Mood::Sleepy {
                let half = BLINK_LENGTH / 2.0;
                let k = if b < half { b / half } else { 1.0 - (b - half) / half };
                pose.lid *= 1.0 - 0.9 * k;
                moving = true;
            }
        }
        match self.mood {
            Mood::Thinking => {
                let phase = (t / SCAN_LENGTH) % 2.0;
                let sweep = if phase < 1.0 { phase } else { 2.0 - phase };
                pose.look = (-1.0 + 2.0 * (sweep * sweep * (3.0 - 2.0 * sweep)), -0.35);
                moving = true;
            }
            Mood::Happy if t < HOP_LENGTH + SQUASH_LENGTH => {
                moving = true;
                if t < HOP_LENGTH {
                    let up = HOP_LENGTH * 0.45;
                    pose.lift = if t < up { ease_out(t / up) } else { 1.0 - ease_in((t - up) / (HOP_LENGTH - up)) } * HOP_HEIGHT * s;
                } else {
                    let k = t - HOP_LENGTH;
                    pose.sx = settle(1.0 + HOP_SQUASH, k, SQUASH_LENGTH);
                    pose.sy = settle(1.0 - HOP_SQUASH, k, SQUASH_LENGTH);
                }
            }
            Mood::Wave if t < WAVE_LENGTH => {
                moving = true;
                let k = t / WAVE_LENGTH * (WAVE_ANGLES.len() - 1) as f32;
                let i = (k as usize).min(WAVE_ANGLES.len() - 2);
                let angle = WAVE_ANGLES[i] + (WAVE_ANGLES[i + 1] - WAVE_ANGLES[i]) * (k - i as f32);
                // GPUI can't rotate a box: the rock reads as a sway of the top of the body.
                pose.sway = angle / 10.0 * 0.06 * s;
            }
            _ => {}
        }
        if look.pop {
            let b = now.duration_since(self.born).as_secs_f32();
            if b < POP_LENGTH {
                pose.scale = settle(0.6, b, POP_LENGTH).max(0.0);
                moving = true;
            }
        }
        (pose, moving)
    }

    /// Draws Chipi and keeps it moving: a frame while something moves, else a timer for the next blink.
    pub fn render<V: 'static>(&mut self, look: Look, window: &mut Window, cx: &mut Context<V>) -> gpui::AnyElement {
        let reduced = cx.reduce_motion();
        let (pose, moving) = self.pose(look, reduced);
        if moving {
            window.request_animation_frame();
            self.wake = None;
        } else if !reduced {
            let now = Instant::now();
            let stale = self.wake.as_ref().is_none_or(|(at, _)| *at != self.next_blink || now >= *at);
            if stale {
                let at = self.next_blink;
                let wait = at.saturating_duration_since(now).max(Duration::from_millis(16));
                let task = cx.spawn(async move |this, cx| {
                    cx.background_executor().timer(wait).await;
                    let _ = this.update(cx, |_, cx| cx.notify());
                });
                self.wake = Some((at, task));
            }
        }
        draw(look, &pose, cx)
    }
}

struct Pose {
    lid: f32,
    look: (f32, f32),
    arc: bool,
    /// Up from the ground, in pixels.
    lift: f32,
    /// Sideways lean of the top, in pixels.
    sway: f32,
    sx: f32,
    sy: f32,
    scale: f32,
}

fn with_alpha(color: u32, alpha: f32) -> Rgba {
    let mut c = rgb(color);
    c.a = alpha;
    c
}

fn draw(look: Look, pose: &Pose, _cx: &App) -> gpui::AnyElement {
    let s = look.size;
    let detail = s >= DETAIL_FROM;
    let (w, h) = (s * pose.sx * pose.scale, s * pose.sy * pose.scale);
    // The box Chipi lives in: room above for the hop, below for the ground, around for the glow.
    let pad = if look.glow { s * 0.45 } else if look.ground { s * 0.1 } else { 0.0 };
    let above = if look.ground || look.glow { HOP_HEIGHT * s } else { 0.0 };
    let below = if look.ground { 0.2 * s } else { 0.0 };
    let (frame_w, frame_h) = (s + pad * 2.0, above + s + below + pad);
    let base = above + s; // y of the body's bottom in the frame.
    let left = (frame_w - w) / 2.0 + pose.sway / 2.0;
    let top = base - h - pose.lift;
    let face: Hsla = rgb(INK).into();
    let eye_color = rgb(0xffffff);

    let mut frame = div().relative().w(px(frame_w)).h(px(frame_h)).flex_shrink_0();
    if look.glow {
        // A radial light from brand at 16 % to clear, as stacked soft circles.
        let center_y = base - s / 2.0;
        for (i, (scale, alpha)) in [(2.1, 0.035), (1.7, 0.04), (1.35, 0.045), (1.05, 0.04)].into_iter().enumerate() {
            let d = s * scale;
            frame = frame.child(div().id(("glow", i)).absolute().left(px((frame_w - d) / 2.0)).top(px(center_y - d / 2.0)).size(px(d)).rounded_full().bg(with_alpha(BRAND, alpha)));
        }
    }
    if look.ground {
        let factor = (1.0 - pose.lift / (0.9 * s)).max(0.35);
        let (gw, gh) = (0.86 * s * factor, 0.14 * s * factor);
        frame = frame.child(div().absolute().left(px((frame_w - gw) / 2.0)).top(px(base + 0.13 * s - gh / 2.0)).w(px(gw)).h(px(gh)).rounded_full().bg(rgba(0x0000_0026)).opacity(factor));
    }
    let mut body = div()
        .absolute()
        .left(px(left))
        .top(px(top))
        .w(px(w))
        .h(px(h))
        .rounded(px(RADIUS * s * pose.scale))
        .bg(face)
        .border_1()
        // A light rim on a dark window, so the dark body keeps its outline.
        .border_color(rgba(if crate::theme::dark() { 0xffff_ff2e } else { 0x0000_002e }))
        .shadow_xs();
    if detail {
        // The top light: the face mixed 16 % toward white, fading out halfway down.
        body = body.child(
            div()
                .absolute()
                .inset_0()
                .rounded(px(RADIUS * s * pose.scale))
                .bg(linear_gradient(170.0, linear_color_stop(rgba(0xffff_ff29), 0.0), linear_color_stop(rgba(0xffff_ff00), 0.55))),
        );
    }
    // Eyes, measured on the body as drawn.
    let unit = s * pose.scale;
    let e = (EYE * unit).max(2.0);
    let reach = REACH * unit;
    let (cx_mid, cy_mid) = (w / 2.0 + pose.look.0 * reach, h / 2.0 + pose.look.1 * reach);
    let gap = EYE_GAP * unit;
    for side in [-1.0f32, 1.0] {
        let x = cx_mid + side * (gap / 2.0 + e / 2.0);
        if pose.arc {
            let (aw, ah) = (1.7 * e, 1.4 * e);
            let (ax, ay) = (x - aw / 2.0, cy_mid - ah / 2.0);
            let stroke = 2.2 * aw / 10.0;
            body = body.child(
                canvas(|_, _, _| {}, move |bounds, _, window, _| {
                    let o = bounds.origin;
                    let at = |px_: f32, py_: f32| point(o.x + px(ax + px_ * aw / 10.0), o.y + px(ay + py_ * ah / 8.0));
                    let mut path = PathBuilder::stroke(px(stroke));
                    path.move_to(at(1.5, 6.5));
                    path.curve_to(at(8.5, 6.5), at(5.0, 0.5));
                    if let Ok(path) = path.build() {
                        window.paint_path(path, eye_color);
                    }
                })
                .absolute()
                .inset_0(),
            );
        } else {
            let eh = (EYE_HEIGHT * e * pose.lid).max(1.0);
            body = body.child(div().absolute().left(px(x - e / 2.0)).top(px(cy_mid - eh / 2.0)).w(px(e)).h(px(eh)).rounded_full().bg(eye_color));
        }
    }
    if pose.arc && detail {
        for side in [-1.0f32, 1.0] {
            let (cw, ch) = (CHEEK_WIDTH * unit, CHEEK_HEIGHT * unit);
            body = body.child(
                div()
                    .absolute()
                    .left(px(w / 2.0 + side * CHEEK_X * unit - cw / 2.0))
                    .top(px(h / 2.0 + CHEEK_Y * unit - ch / 2.0))
                    .w(px(cw))
                    .h(px(ch))
                    .rounded_full()
                    .bg(with_alpha(BRAND, CHEEK_OPACITY)),
            );
        }
    }
    frame.child(body).into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hops_lands_and_settles() {
        let mut chipi = Chipi::default();
        chipi.set_mood(Mood::Happy);
        let (_, moving) = chipi.pose(Look::new(52.0), false);
        assert!(moving);
        chipi.since = Instant::now() - Duration::from_secs(2);
        chipi.next_blink = Instant::now() + Duration::from_secs(3);
        let (pose, moving) = chipi.pose(Look::new(52.0), false);
        assert!(!moving && pose.lift == 0.0 && pose.sx == 1.0 && pose.arc);
        assert_eq!(settle(0.6, 1.0, 0.5), 1.0);
    }
}
