//! `underleaf-mcp`: the MCP server and the app's engine. One program with `underleaf`; see `underleaf_mcp::cli`.

fn main() -> std::process::ExitCode {
    underleaf_mcp::cli::main()
}
