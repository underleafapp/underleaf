use std::path::PathBuf;

use clap::{
    CommandFactory, Parser, Subcommand,
    error::{ContextKind, ErrorKind},
};

use super::USAGE;

#[derive(Parser)]
#[command(
    name = "underleaf",
    version = crate::VERSION,
    disable_help_subcommand = true,
    args_override_self = true
)]
pub(super) struct Cli {
    #[arg(long, global = true)]
    pub root: Option<PathBuf>,
    #[command(subcommand)]
    pub command: Option<Command>,
}

#[derive(Subcommand)]
pub(super) enum Command {
    Mcp {
        #[arg(value_parser = ["serve"])]
        action: Option<String>,
    },
    Tool {
        name: String,
        #[arg(default_value = "{}", allow_negative_numbers = true)]
        input: String,
    },
    Read {
        #[command(flatten)]
        range: Range,
        #[arg(long)]
        format: Option<String>,
        #[arg(long)]
        compact: bool,
    },
    Layout {
        #[command(flatten)]
        range: Range,
        #[arg(long)]
        quality: bool,
    },
    Check {
        file: String,
    },
    Build {
        file: String,
        #[arg(long)]
        out: Option<PathBuf>,
        #[arg(long)]
        title: Option<String>,
        #[arg(long)]
        format: Option<String>,
        // Absent, default PDF name, or explicit destination.
        #[arg(long)]
        pdf: Option<Option<PathBuf>>,
    },
    Optimize {
        file: String,
        #[arg(long, value_parser = clap::value_parser!(u64).range(1..=100_000))]
        target_pages: Option<u64>,
        #[arg(long, conflicts_with = "dry_run")]
        apply: bool,
        #[arg(long)]
        dry_run: bool,
    },
    Preview {
        file: String,
        #[arg(long, conflicts_with_all = ["pages", "review", "contact_sheet"], value_parser = clap::value_parser!(u64).range(1..))]
        page: Option<u64>,
        #[arg(long, conflicts_with = "review", value_delimiter = ',', value_parser = page_number)]
        pages: Vec<u64>,
        #[arg(long)]
        contact_sheet: bool,
        #[arg(long)]
        review: bool,
        #[arg(long)]
        out: Option<PathBuf>,
    },
    Export {
        file: String,
        #[arg(long)]
        out: Option<PathBuf>,
    },
    Open {
        #[arg(required = true)]
        files: Vec<String>,
        #[arg(long, default_value_t = 0)]
        port: u16,
        #[arg(long)]
        browser: bool,
        #[arg(long)]
        continuous: bool,
    },
    Skill {
        #[arg(value_parser = ["install", "show"], default_value = "install")]
        action: String,
        #[arg(long, default_value = "auto")]
        agent: String,
    },
    Login,
    Logout,
    Whoami,
    Share {
        file: String,
        #[arg(long)]
        off: bool,
    },
    Help,
    Version,
}

#[derive(clap::Args)]
pub(super) struct Range {
    pub file: String,
    #[arg(long)]
    pub offset: Option<u64>,
    #[arg(long)]
    pub limit: Option<u64>,
}

fn page_number(value: &str) -> Result<u64, &'static str> {
    value.trim().parse().ok().filter(|n| *n > 0).ok_or("use positive page numbers, e.g. 1,3,5")
}

fn closest_command(word: &str) -> Option<String> {
    let word = word.to_lowercase();
    Cli::command()
        .get_subcommands()
        .map(|cmd| {
            (
                strsim::osa_distance(&word, cmd.get_name()),
                cmd.get_name().to_owned(),
            )
        })
        .filter(|(distance, command)| *distance <= 2 && *distance < command.len() - 1)
        .min()
        .map(|(_, command)| command)
}

fn usage_of(command: &str) -> Option<&'static str> {
    match command {
        "version" => Some("underleaf version"),
        "help" => Some("underleaf help"),
        "logout" | "whoami" => USAGE.lines().find(|line| line.contains(command)),
        _ => USAGE
            .lines()
            .find(|line| line.split(' ').nth(1) == Some(command)),
    }
}

/// Keep the compact, example-based help and the CLI's own exit codes. Clap's
/// default error exit (2) is reserved for documents with diagnostics.
pub(super) fn parse() -> Result<Cli, std::process::ExitCode> {
    let error = match Cli::try_parse() {
        Ok(cli) => return Ok(cli),
        Err(error) => error,
    };
    let context = |key| error.get(key).map(ToString::to_string).unwrap_or_default();
    match error.kind() {
        ErrorKind::DisplayVersion => {
            println!("underleaf {}", crate::VERSION);
            return Err(std::process::ExitCode::SUCCESS);
        }
        ErrorKind::DisplayHelp => {
            println!("{USAGE}");
            return Err(std::process::ExitCode::SUCCESS);
        }
        ErrorKind::InvalidSubcommand => {
            let word = context(ContextKind::InvalidSubcommand);
            let meant = closest_command(&word)
                .map(|command| format!(" Did you mean {command}?"))
                .unwrap_or_default();
            eprintln!(
                "There is no command \"{word}\".{meant}\nRun underleaf help to see them all."
            );
        }
        ErrorKind::MissingRequiredArgument => {
            let usage = context(ContextKind::Usage);
            let command = usage.split_whitespace().nth(2).unwrap_or_default();
            let line = usage_of(command).unwrap_or(USAGE);
            eprintln!("Use it like this:\n  {line}");
        }
        _ => eprint!("{error}"),
    }
    Err(std::process::ExitCode::FAILURE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mistyped_command_finds_the_one_meant() {
        for (typed, meant) in [
            ("chekc", "check"),
            ("exprot", "export"),
            ("raed", "read"),
            ("Open", "open"),
            ("logn", "login"),
        ] {
            assert_eq!(closest_command(typed).as_deref(), Some(meant), "{typed}");
        }
        assert_eq!(closest_command("frobnicate"), None);
        assert_eq!(closest_command("x"), None);
    }

    #[test]
    fn a_command_without_its_file_shows_its_own_line() {
        Cli::command().debug_assert();
        for cmd in Cli::command().get_subcommands() {
            let command = cmd.get_name();
            assert!(usage_of(command).unwrap().contains(command), "{command}");
        }
    }

    #[test]
    fn build_distinguishes_all_three_pdf_modes() {
        for (options, expected) in [
            (vec![], None),
            (vec!["--pdf"], Some(None)),
            (
                vec!["--pdf", "proof.pdf"],
                Some(Some(PathBuf::from("proof.pdf"))),
            ),
        ] {
            let cli = Cli::try_parse_from(
                ["underleaf", "build", "-", "--out", "a.underleaf"]
                    .into_iter()
                    .chain(options)
                    .chain(["--root", "work"]),
            )
            .unwrap();
            assert_eq!(cli.root, Some(PathBuf::from("work")));
            let Some(Command::Build { file, pdf, .. }) = cli.command else {
                panic!()
            };
            assert_eq!(file, "-");
            assert_eq!(pdf, expected);
        }
    }

    #[test]
    fn server_and_editor_invocations() {
        for args in [
            vec!["mcp"],
            vec!["--root", ".", "mcp", "serve"],
            vec!["mcp", "serve", "--root", "."],
        ] {
            let cli = Cli::try_parse_from(["underleaf-mcp"].into_iter().chain(args)).unwrap();
            assert!(matches!(cli.command, Some(Command::Mcp { .. })));
        }
        let cli = Cli::try_parse_from([
            "underleaf",
            "open",
            "a",
            "--browser",
            "b",
            "--port",
            "4729",
            "--continuous",
        ])
        .unwrap();
        assert!(
            matches!(cli.command, Some(Command::Open { files, port: 4729, browser: true, continuous: true }) if files == ["a", "b"])
        );
    }

    #[test]
    fn version_stops_before_dispatch() {
        let result = Cli::try_parse_from(["underleaf", "--version", "share", "a"]);
        assert_eq!(result.err().unwrap().kind(), ErrorKind::DisplayVersion);
    }

    #[test]
    fn invalid_arguments_are_rejected_before_dispatch() {
        for args in [
            vec!["tool", "name", "{}", "extra"],
            vec!["check", "a", "b"],
            vec!["check", "a", "--format", "json"],
            vec!["optimize", "a", "--apply", "--dry-run"],
            vec!["optimize", "a", "--target-pages", "0"],
            vec!["optimize", "a", "--target-pages", "100001"],
            vec!["preview", "a", "--page", "1", "--contact-sheet"],
            vec!["preview", "a", "--pages", "1,3", "--review"],
            vec!["preview", "a", "--pages", "1,0"],
            vec!["preview", "a", "--page", "0"],
            vec!["read", "a", "--offset", "-1"],
            vec!["open", "a", "--port", "65536"],
            vec!["build", "a", "--out"],
            vec!["mcp", "other"],
            vec!["skill", "other"],
        ] {
            assert!(
                Cli::try_parse_from(["underleaf"].into_iter().chain(args.iter().copied())).is_err(),
                "{args:?}"
            );
        }
    }
}
