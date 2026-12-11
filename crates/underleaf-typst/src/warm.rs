//! `typst::compile`, started from the last layout's introspection instead of an empty one.
//!
//! Typst lays a document out again until what it reads about itself (counters,
//! page numbers, the contents, references) stops changing. A fresh compile
//! starts knowing nothing, so every edit costs at least two full passes, and
//! three when anything reads a page number. An edit rarely changes those
//! answers, so starting from the previous layout's answers usually settles in
//! one pass. The check is the same as Typst's: a pass is kept only when what it
//! read matches what it produced, so the result is the one a fresh compile gives.

use comemo::{Track, Tracked};
use typst::World;
use typst::diag::{SourceResult, Warned};
use typst::engine::{Engine, Route, Sink, Traced};
use typst::foundations::{Output, StyleChain, Target, TargetElem};
use typst::introspection::{EmptyIntrospector, Introspector, MAX_ITERS};
use typst::utils::Protected;
use typst_layout::PagedDocument;

pub fn compile(world: &dyn World, previous: Option<&PagedDocument>) -> Warned<SourceResult<PagedDocument>> {
    let mut sink = Sink::new();
    let traced = Traced::default();
    let output = compile_impl(world.track(), traced.track(), &mut sink, previous);
    Warned { output, warnings: sink.warnings() }
}

fn compile_impl(
    world: Tracked<dyn World + '_>,
    traced: Tracked<Traced>,
    sink: &mut Sink,
    previous: Option<&PagedDocument>,
) -> SourceResult<PagedDocument> {
    let library = world.library();
    let base = StyleChain::new(&library.styles);
    let target = TargetElem::target.set(Target::Paged).wrap();
    let styles = base.chain(&target);
    let empty = EmptyIntrospector;
    let main = world.main();
    let main = world.source(main).map_err(|err| typst::ecow::eco_vec![typst::diag::SourceDiagnostic::error(typst::syntax::Span::detached(), err.to_string())])?;
    let content = typst_eval::eval(world, library, traced, sink.track_mut(), Route::default().track(), &main)?.content();

    let mut last: Option<PagedDocument> = None;
    // A warm start can cost one more pass than a cold one when the edit moved the answers.
    for iteration in 0..=MAX_ITERS {
        let introspector: &dyn Introspector = match (&last, previous) {
            (Some(doc), _) => Output::introspector(doc),
            (None, Some(doc)) => Output::introspector(doc),
            (None, None) => &empty,
        };
        let constraint = comemo::Constraint::new();
        let mut subsink = Sink::new();
        let mut engine = Engine {
            library,
            world,
            introspector: Protected::new(introspector.track_with(&constraint)),
            traced,
            sink: subsink.track_mut(),
            route: Route::default(),
        };
        let document = PagedDocument::create(&mut engine, &content, styles)?;
        let stable = constraint.validate(Output::introspector(&document));
        if stable || iteration == MAX_ITERS {
            sink.extend_from_sink(subsink);
            let delayed = sink.delayed();
            if !delayed.is_empty() {
                return Err(delayed);
            }
            return Ok(document);
        }
        last = Some(document);
    }
    unreachable!()
}
