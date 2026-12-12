//! Main's color palette (`font-color-data.ts` DEFAULT_COLORS), ten to a row, as a grid of
//! swatches. Used by the table cell color menu.

use gpui::{AnyElement, App, ClickEvent, Window, div, prelude::*, px, rgb};

pub const COLORS: [(&str, &str); 80] = [
    ("black", "#000000"),
    ("dark grey 4", "#434343"),
    ("dark grey 3", "#666666"),
    ("dark grey 2", "#999999"),
    ("dark grey 1", "#B7B7B7"),
    ("grey", "#CCCCCC"),
    ("light grey 1", "#D9D9D9"),
    ("light grey 2", "#EFEFEF"),
    ("light grey 3", "#F3F3F3"),
    ("white", "#FFFFFF"),
    ("red berry", "#980100"),
    ("red", "#FE0000"),
    ("orange", "#FE9900"),
    ("yellow", "#FEFF00"),
    ("green", "#00FF00"),
    ("cyan", "#00FFFF"),
    ("cornflower blue", "#4B85E8"),
    ("blue", "#1300FF"),
    ("purple", "#9900FF"),
    ("magenta", "#FF00FF"),
    ("light red berry 3", "#E6B8AF"),
    ("light red 3", "#F4CCCC"),
    ("light orange 3", "#FCE4CD"),
    ("light yellow 3", "#FFF2CC"),
    ("light green 3", "#D9EAD3"),
    ("light cyan 3", "#D0DFE3"),
    ("light cornflower blue 3", "#C9DAF8"),
    ("light blue 3", "#CFE1F3"),
    ("light purple 3", "#D9D2E9"),
    ("light magenta 3", "#EAD1DB"),
    ("light red berry 2", "#DC7E6B"),
    ("light red 2", "#EA9999"),
    ("light orange 2", "#F9CB9C"),
    ("light yellow 2", "#FFE598"),
    ("light green 2", "#B7D6A8"),
    ("light cyan 2", "#A1C4C9"),
    ("light cornflower blue 2", "#A4C2F4"),
    ("light blue 2", "#9FC5E8"),
    ("light purple 2", "#B5A7D5"),
    ("light magenta 2", "#D5A6BD"),
    ("light red berry 1", "#CC4125"),
    ("light red 1", "#E06666"),
    ("light orange 1", "#F6B26B"),
    ("light yellow 1", "#FFD966"),
    ("light green 1", "#93C47D"),
    ("light cyan 1", "#76A5AE"),
    ("light cornflower blue 1", "#6C9EEB"),
    ("light blue 1", "#6FA8DC"),
    ("light purple 1", "#8D7CC3"),
    ("light magenta 1", "#C27BA0"),
    ("dark red berry 1", "#A61B00"),
    ("dark red 1", "#CC0000"),
    ("dark orange 1", "#E59138"),
    ("dark yellow 1", "#F1C231"),
    ("dark green 1", "#6AA74F"),
    ("dark cyan 1", "#45818E"),
    ("dark cornflower blue 1", "#3B78D8"),
    ("dark blue 1", "#3E84C6"),
    ("dark purple 1", "#664EA6"),
    ("dark magenta 1", "#A64D78"),
    ("dark red berry 2", "#84200D"),
    ("dark red 2", "#990001"),
    ("dark orange 2", "#B45F05"),
    ("dark yellow 2", "#BF9002"),
    ("dark green 2", "#38761D"),
    ("dark cyan 2", "#124F5C"),
    ("dark cornflower blue 2", "#1155CB"),
    ("dark blue 2", "#0C5394"),
    ("dark purple 2", "#351C75"),
    ("dark magenta 2", "#741B47"),
    ("dark red berry 3", "#5B0F00"),
    ("dark red 3", "#660000"),
    ("dark orange 3", "#783F04"),
    ("dark yellow 3", "#7E6000"),
    ("dark green 3", "#274E12"),
    ("dark cyan 3", "#0D343D"),
    ("dark cornflower blue 3", "#1B4487"),
    ("dark blue 3", "#083763"),
    ("dark purple 3", "#1F124D"),
    ("dark magenta 3", "#4C1130"),
];

fn hex(value: &str) -> u32 {
    u32::from_str_radix(value.trim_start_matches('#'), 16).unwrap_or(0)
}

fn sentence(name: &str) -> String {
    let mut chars = name.chars();
    chars.next().map(|first| first.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// The palette as swatches; `current` gets a ring. `pick` gets the chosen value.
pub fn swatches(id: &'static str, current: Option<&str>, pick: impl Fn(&'static str, &mut Window, &mut App) + Clone + 'static) -> AnyElement {
    let mut grid = div().flex().flex_col().gap(px(3.0)).p_1();
    for (r, row) in COLORS.chunks(10).enumerate() {
        let mut line = div().flex().gap(px(3.0));
        for (c, (name, value)) in row.iter().enumerate() {
            let pick = pick.clone();
            let chosen = current.is_some_and(|v| v.eq_ignore_ascii_case(value));
            line = line.child(
                div()
                    .id((id, r * 10 + c))
                    .size(px(18.0))
                    .rounded(px(4.0))
                    .bg(rgb(hex(value)))
                    .border_1()
                    .border_color(if chosen { crate::theme::brand() } else { crate::theme::line() })
                    .when(chosen, |s| s.border_2())
                    .hover(|s| s.border_color(crate::theme::ink_muted()))
                    .tooltip(crate::icons::tip_owned(sentence(name)))
                    .on_click(move |_: &ClickEvent, window, cx| pick(value, window, cx)),
            );
        }
        grid = grid.child(line);
    }
    grid.into_any_element()
}

#[cfg(test)]
mod tests {
    #[test]
    fn colors_read_as_hex() {
        assert_eq!(super::hex("#FCE4CD"), 0xFCE4CD);
        assert!(super::COLORS.iter().all(|(_, v)| v.len() == 7));
    }
}
