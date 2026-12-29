//! What an item is called and the line under it in the list.
//!
//! A Doc has no title field: its first line is its title, as in Drafts,
//! and the line stays in the text. The markdown around it is dropped.

/// A line without the markdown that opens and wraps it.
fn plain(line: &str) -> String {
    let mut s = line.trim();
    loop {
        let before = s;
        for mark in ["- [ ] ", "- [x] ", "- [X] ", "- ", "* ", "+ ", "> "] {
            s = s.strip_prefix(mark).unwrap_or(s).trim_start();
        }
        let hashes = s.bytes().take_while(|b| *b == b'#').count();
        if (1..=6).contains(&hashes) && s[hashes..].starts_with(' ') {
            s = s[hashes..].trim_start();
        }
        if s == before {
            break;
        }
    }
    let mut out = String::new();
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        // ![alt](image.png|300) and [text](url): the words only.
        let image = rest.starts_with("![");
        if image || c == '[' {
            let open = if image { 2 } else { 1 };
            if let Some(mid) = rest.find("](") {
                if let Some(end) = rest[mid..].find(')') {
                    let words = rest[open..mid].trim();
                    out.push_str(if image && words.is_empty() { "Image" } else { words });
                    rest = &rest[mid + end + 1..];
                    continue;
                }
            }
        }
        if let Some(mark) = ["**", "__", "~~", "==", "`", "*"].into_iter().find(|m| rest.starts_with(m)) {
            rest = &rest[mark.len()..];
            continue;
        }
        out.push(c);
        rest = &rest[c.len_utf8()..];
    }
    out.trim().to_string()
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max).collect();
    let cut = cut.rsplit_once(' ').map(|(a, _)| a).filter(|a| a.chars().count() > max / 2).unwrap_or(&cut);
    format!("{}…", cut.trim_end())
}

/// (title, excerpt) of a Doc. The title is empty for a Doc with no words.
pub fn of_doc(text: &str) -> (String, String) {
    // Ennous can keep properties at the top; they are no one's first line.
    let body = text
        .strip_prefix("---\n")
        .and_then(|rest| rest.find("\n---").map(|at| &rest[at + 4..]))
        .unwrap_or(text);
    let mut lines = body.lines().map(plain).filter(|l| l.chars().any(char::is_alphanumeric));
    let title = lines.next().unwrap_or_default();
    let mut excerpt = String::new();
    for line in lines {
        if !excerpt.is_empty() {
            excerpt.push(' ');
        }
        excerpt.push_str(&line);
        if excerpt.chars().count() > 160 {
            break;
        }
    }
    (clip(&title, 80), clip(&excerpt, 160))
}

/// The words on a notebook's canvas, for the line under its name.
pub fn of_notebook(data_json: &str) -> String {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(data_json) else { return String::new() };
    let shapes = v.get("shapes").or(Some(&v)).and_then(|s| s.as_array());
    let mut words = Vec::new();
    let mut n = 0;
    for s in shapes.into_iter().flatten() {
        let text = s.get("text").and_then(|t| t.as_str()).map(|t| of_doc(t).0).unwrap_or_default();
        if !text.is_empty() {
            n += text.len();
            words.push(text);
            if n > 160 {
                break;
            }
        }
    }
    clip(&words.join(" · "), 160)
}

/// Everything written on a canvas, to search in.
pub fn all_words(data_json: &str) -> String {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(data_json) else { return String::new() };
    let shapes = v.get("shapes").or(Some(&v)).and_then(|s| s.as_array());
    let texts: Vec<&str> = shapes.into_iter().flatten().filter_map(|s| s.get("text")?.as_str()).collect();
    texts.join("\n")
}

/// The line of `text` a search for `words` (in lower case) is about: one
/// with them side by side, or the one with most of them. Empty when that
/// is only the title of a Doc.
pub fn line_with(text: &str, words: &[String], is_doc: bool) -> String {
    let phrase = words.join(" ");
    let score = |line: &str| {
        let line = line.to_lowercase();
        if line.contains(&phrase) { words.len() + 1 } else { words.iter().filter(|w| line.contains(*w)).count() }
    };
    let title = if is_doc { of_doc(text).0 } else { String::new() };
    let mut untitled = !is_doc;
    let mut best = (0, String::new());
    let lines = text.lines().map(plain).filter(|l| !l.is_empty());
    for line in lines {
        // The first line that is the title, and no later one that repeats it.
        if !untitled && clip(&line, 80) == title {
            untitled = true;
            continue;
        }
        let n = score(&line);
        if n > best.0 {
            best = (n, line);
        }
    }
    // In what markdown hides, an address say: the line as it was written.
    if best.0 == 0 && score(&title) == 0 {
        if let Some(line) = text.lines().max_by_key(|l| (score(l), std::cmp::Reverse(l.len()))).filter(|l| score(l) > 0) {
            best.1 = line.trim().to_string();
        }
    }
    around(&best.1, words, &phrase)
}

/// A long paragraph, from a little before the words.
fn around(line: &str, words: &[String], phrase: &str) -> String {
    const BEFORE: usize = 60;
    const MOST: usize = 300;
    // One for one, so that a place in it is a place in the line.
    let low: Vec<char> = line.chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect();
    if low.len() <= MOST {
        return line.to_string();
    }
    let place = |of: &str| {
        let of: Vec<char> = of.chars().collect();
        low.windows(of.len().max(1)).position(|w| w == of)
    };
    let at = place(phrase).or_else(|| words.iter().filter_map(|w| place(w)).min()).unwrap_or(0);
    let from = if at <= BEFORE { 0 } else { at - BEFORE };
    let cut: String = line.chars().skip(from).take(MOST).collect();
    let end = if from + MOST < low.len() { "…" } else { "" };
    format!("{}{}{end}", if from > 0 { "…" } else { "" }, cut.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_line_is_the_title() {
        let (t, e) = of_doc("\n## A **bold** plan\n\n- [ ] milk\n- eggs and [bread](https://x.y)\n");
        assert_eq!(t, "A bold plan");
        assert_eq!(e, "milk eggs and bread");
    }

    #[test]
    fn properties_and_rules_are_skipped() {
        let (t, _) = of_doc("---\nstatus: draft\n---\n\n---\nReal start");
        assert_eq!(t, "Real start");
        assert_eq!(of_doc("  \n\n").0, "");
    }

    #[test]
    fn long_first_line_breaks_at_a_word() {
        let (t, _) = of_doc(&"word ".repeat(60));
        assert!(t.ends_with("word…") && t.chars().count() <= 81, "{t}");
    }

    #[test]
    fn the_line_a_search_is_about() {
        let words = |q: &str| q.split(' ').map(String::from).collect::<Vec<_>>();
        let text = "# Shopping\n\nmilk and **brown** eggs\n- [a cow](https://moo.org/brown)\nA brown cow, and brown bread";
        assert_eq!(line_with(text, &words("eggs"), true), "milk and brown eggs");
        assert_eq!(line_with(text, &words("brown cow"), true), "A brown cow, and brown bread");
        assert_eq!(line_with(text, &words("shopping"), true), "");
        assert_eq!(line_with(text, &words("moo.org"), true), "- [a cow](https://moo.org/brown)");
        assert_eq!(line_with("one\ntwo", &words("one"), false), "one");
        let long = format!("Title\n{}Needle{}", "wörd ".repeat(100), " tail".repeat(100));
        let line = line_with(&long, &words("needle"), true);
        assert!(line.starts_with('…') && line.ends_with('…') && line.contains("Needle tail"), "{line}");
    }

    #[test]
    fn a_notebook_lists_its_words() {
        assert_eq!(of_notebook(r##"{"shapes":[{"type":"draw"},{"type":"text","text":"# One"},{"text":"two"}]}"##), "One · two");
        assert_eq!(of_notebook("nonsense"), "");
    }
}
