//! The layout thread. It owns the Typst session, so a layout never holds the
//! window's thread: an edit sends the changed blocks here and the window keeps
//! drawing. For a keystroke in a paragraph, the engine's fast path
//! (`Session::update_delta_try_fast`) sets that paragraph alone and, when its
//! line boxes stay where they were, hands back the page with the new text and
//! the band of it that changed, drawn at once; the full layout follows and is
//! the record. Edits that arrive while a layout runs are merged into the next.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use gpui::RenderImage;
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::Value;
use typst_layout::Page;
use underleaf_typst::Session;
use underleaf_typst::inspect::{self, PageMap};

use crate::geometry::PageCarets;
use crate::pages::{Density, page_hash, rasterize};

/// What changed in the document since the last request.
pub enum Change {
    /// The whole document (opened, merged, a structural edit, publishing settings).
    Whole(Value),
    /// These top-level blocks, by id, replace their old versions.
    Blocks(Vec<Value>),
}

enum Job {
    Layout { revision: u64, change: Change, dirty: Option<FxHashSet<String>>, figures: bool, density: Density },
    Pdf(Sender<Result<Vec<u8>, String>>),
}

/// The edited paragraph's page, drawn before the full layout.
pub struct Fast {
    /// 1-based.
    pub page: usize,
    pub drawn: Page,
    pub hash: u128,
    pub carets: PageCarets,
    /// The band of the page that changed, in points from the top, rasterized at the request's density.
    pub band_top: f64,
    pub band_height: f64,
    pub band: Arc<RenderImage>,
}

pub struct Full {
    pub pages: Vec<Page>,
    pub hashes: Vec<u128>,
    pub map: Option<PageMap>,
    /// Carets of the pages that changed (1-based), for `Geometry::update`.
    pub carets: Vec<(usize, PageCarets)>,
    pub ms: f64,
}

pub enum Reply {
    /// The fast page for `revision`, or None when the edit needs the full layout to be drawn.
    Fast { revision: u64, fast: Option<Box<Fast>> },
    Full { revision: u64, result: Result<Full, String> },
}

pub struct Worker {
    jobs: Sender<Job>,
    replies: Receiver<Reply>,
    wake: Option<futures::channel::mpsc::UnboundedReceiver<()>>,
}

impl Worker {
    /// Starts the thread with a session that has already laid `value` out.
    pub fn spawn(session: Session, value: Value, path: PathBuf, hashes: Vec<u128>) -> Worker {
        let (jobs, job_rx) = channel::<Job>();
        let (reply_tx, replies) = channel::<Reply>();
        let (wake_tx, wake) = futures::channel::mpsc::unbounded();
        std::thread::Builder::new()
            .name("underleaf-layout".into())
            .spawn(move || {
                let mut state = State { session, value, path, hashes };
                let send = |reply: Reply| {
                    let _ = reply_tx.send(reply);
                    let _ = wake_tx.unbounded_send(());
                };
                while let Ok(first) = job_rx.recv() {
                    let mut batch = vec![first];
                    batch.extend(job_rx.try_iter());
                    let mut pending: Option<(u64, Option<FxHashSet<String>>, bool, Density)> = None;
                    for job in batch {
                        match job {
                            Job::Layout { revision, change, dirty, figures, density } => {
                                state.apply(change);
                                let previous = pending.take();
                                let figures = figures || previous.as_ref().is_some_and(|p| p.2);
                                let merged = match previous {
                                    None => dirty,
                                    Some((_, before, ..)) => match (before, dirty) {
                                        (Some(mut a), Some(b)) => {
                                            a.extend(b);
                                            Some(a)
                                        }
                                        _ => None,
                                    },
                                };
                                pending = Some((revision, merged, figures, density));
                            }
                            Job::Pdf(answer) => {
                                if let Some((revision, dirty, figures, density)) = pending.take() {
                                    state.layout(revision, dirty, figures, density, &send);
                                }
                                let pdf = state.session.last().ok_or_else(|| "nothing laid out".to_string()).and_then(underleaf_typst::pdf);
                                let _ = answer.send(pdf);
                            }
                        }
                    }
                    if let Some((revision, dirty, figures, density)) = pending {
                        state.layout(revision, dirty, figures, density, &send);
                    }
                }
            })
            .expect("the layout thread starts");
        Worker { jobs, replies, wake: Some(wake) }
    }

    pub fn request(&self, revision: u64, change: Change, dirty: Option<FxHashSet<String>>, figures: bool, density: Density) {
        let _ = self.jobs.send(Job::Layout { revision, change, dirty, figures, density });
    }

    /// The PDF of the document as laid out once every request sent so far is done.
    pub fn pdf(&self) -> Receiver<Result<Vec<u8>, String>> {
        let (answer, receiver) = channel();
        let _ = self.jobs.send(Job::Pdf(answer));
        receiver
    }

    /// A reply, waiting at most until `deadline`.
    pub fn next(&self, deadline: Option<Instant>) -> Option<Reply> {
        match deadline {
            None => self.replies.try_recv().ok(),
            Some(deadline) => match self.replies.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(reply) => Some(reply),
                Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => None,
            },
        }
    }

    /// Wakes whoever takes it each time a reply is waiting.
    pub fn take_wake(&mut self) -> Option<futures::channel::mpsc::UnboundedReceiver<()>> {
        self.wake.take()
    }
}

struct State {
    session: Session,
    value: Value,
    path: PathBuf,
    hashes: Vec<u128>,
}

impl State {
    fn apply(&mut self, change: Change) {
        match change {
            Change::Whole(value) => self.value = value,
            Change::Blocks(blocks) => {
                let Some(content) = self.value.get_mut("content").and_then(Value::as_array_mut) else { return };
                let mut by_id: FxHashMap<String, Value> = blocks.into_iter().filter_map(|b| Some((b.get("id")?.as_str()?.to_string(), b))).collect();
                for slot in content.iter_mut() {
                    if let Some(new) = slot.get("id").and_then(Value::as_str).and_then(|id| by_id.remove(id)) {
                        *slot = new;
                    }
                }
            }
        }
    }

    fn layout(&mut self, revision: u64, dirty: Option<FxHashSet<String>>, figures: bool, density: Density, send: &impl Fn(Reply)) {
        if figures {
            self.session.resources = crate::document::resources(&self.value, &self.path);
        }
        let started = Instant::now();
        let result = self.session.update_delta_try_fast(&self.value, dirty.as_ref(), |fast| {
            let fast = fast.map(|fast| {
                let band = rasterize(&fast.band.page, density);
                Box::new(Fast { page: fast.page, hash: page_hash(&fast.drawn), drawn: fast.drawn, carets: fast.carets, band_top: fast.band.top, band_height: fast.band.height, band })
            });
            send(Reply::Fast { revision, fast });
        });
        let result = match result {
            Ok(rendered) => {
                let pages = rendered.document.pages().to_vec();
                let hashes: Vec<u128> = pages.iter().map(page_hash).collect();
                let changed: FxHashSet<usize> = hashes.iter().enumerate().filter(|(i, h)| self.hashes.get(*i) != Some(h)).map(|(i, _)| i + 1).collect();
                let carets = inspect::pages_carets(rendered, |page| changed.contains(&page));
                let map = self.session.page_map();
                self.hashes = hashes.clone();
                Ok(Full { pages, hashes, map, carets, ms: started.elapsed().as_secs_f64() * 1e3 })
            }
            Err(e) => Err(e),
        };
        send(Reply::Full { revision, result });
    }
}

/// How long an edit waits for its fast page before the window draws without it.
pub const FAST_WAIT: Duration = Duration::from_millis(12);
