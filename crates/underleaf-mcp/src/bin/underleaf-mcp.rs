//! `underleaf-mcp --root <folder>`: the headless MCP server, for agents that drive Underleaf without the app open.

fn main() {
    let mut args = std::env::args().skip(1);
    let mut root = std::env::current_dir().unwrap_or_else(|_| ".".into());
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--root" => {
                if let Some(value) = args.next() {
                    root = value.into();
                }
            }
            "--help" | "-h" => {
                eprintln!("underleaf-mcp [--root <folder>]\nServes Underleaf over MCP on stdin and stdout.");
                return;
            }
            _ => {}
        }
    }
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("the async runtime starts");
    if let Err(error) = runtime.block_on(underleaf_mcp::serve_stdio(root)) {
        eprintln!("Underleaf MCP server stopped: {error}");
        std::process::exit(1);
    }
}
