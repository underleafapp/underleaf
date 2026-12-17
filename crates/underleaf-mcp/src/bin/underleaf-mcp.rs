//! `underleaf-mcp --root <folder>`: the headless MCP server, for agents that drive Underleaf without the app open.
//! `underleaf-mcp engine`: the desktop app's engine (JSON lines on stdin and stdout, `underleaf-engine`).

fn main() {
    if std::env::args().nth(1).as_deref() == Some("engine") {
        underleaf_engine::run();
        return;
    }
    // `underleaf export` asks this of the engine beside an installed app: one that answers can print headless.
    if std::env::args().nth(1).as_deref() == Some("--version") {
        println!("underleaf-mcp {}", option_env!("UNDERLEAF_VERSION").unwrap_or(env!("CARGO_PKG_VERSION")));
        return;
    }
    let mut args = std::env::args().skip(1);
    let mut root = std::env::current_dir().unwrap_or_else(|_| ".".into());
    let (mut mode, mut approval, mut session, mut key) = (None, None, String::new(), None);
    let mut sources = underleaf_mcp::sources::SourcesConfig::default();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--root" => {
                if let Some(value) = args.next() {
                    root = value.into();
                }
            }
            "--commands" => mode = args.next().and_then(|m| underleaf_mcp::run_command::Mode::parse(&m)),
            "--approval" => approval = args.next(),
            // The app's secret for this run, in a file only this user can read (not in the arguments, which `ps` shows).
            "--approval-key" => key = args.next().and_then(|file| std::fs::read_to_string(file).ok()).map(|k| k.trim().to_string()),
            "--session" => session = args.next().unwrap_or_default(),
            "--sources" => sources.folders.extend(args.next().map(std::path::PathBuf::from)),
            "--document" => sources.document = args.next().map(std::path::PathBuf::from),
            "--help" | "-h" => {
                eprintln!("underleaf-mcp [--root <folder>] [--commands ask|turbo --approval <host:port> --approval-key <file> --session <name>] [--sources <folder>]... [--document <file>]\nServes Underleaf over MCP on stdin and stdout.");
                return;
            }
            _ => {}
        }
    }
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("the async runtime starts");
    if let Err(error) = runtime.block_on(underleaf_mcp::serve_stdio_full(root, mode.map(|mode| underleaf_mcp::run_command::CommandConfig { mode, approval, session, key }), sources)) {
        eprintln!("Underleaf MCP server stopped: {error}");
        std::process::exit(1);
    }
}
