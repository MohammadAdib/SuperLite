//! Reading files: which encoding, and which language.

use crate::app::LANGS;

/// The text, or `None` if this isn't any. `d` may stop in the middle of a character.
pub fn decode(d: &[u8]) -> Option<String> {
    let utf16 = |d: &[u8], big: bool| {
        let units: Vec<u16> = d.chunks_exact(2).map(|b| if big { u16::from_be_bytes([b[0], b[1]]) } else { u16::from_le_bytes([b[0], b[1]]) }).collect();
        String::from_utf16_lossy(&units)
    };
    let text = if let Some(d) = d.strip_prefix(b"\xEF\xBB\xBF") {
        String::from_utf8_lossy(d).into_owned()
    } else if let Some(d) = d.strip_prefix(b"\xFF\xFE") {
        utf16(d, false)
    } else if let Some(d) = d.strip_prefix(b"\xFE\xFF") {
        utf16(d, true)
    } else {
        let head = &d[..d.len().min(8192)];
        let zeros = |odd: usize| head.iter().skip(odd).step_by(2).filter(|&&b| b == 0).count();
        if head.contains(&0) {
            // Every other byte is zero in UTF-16 text that's mostly English. Any other zeros mean it isn't text.
            let half = head.len() / 2;
            match (zeros(0), zeros(1)) {
                (0, n) if n * 10 > half * 7 => utf16(d, false),
                (n, 0) if n * 10 > half * 7 => utf16(d, true),
                _ => return None,
            }
        } else {
            match std::str::from_utf8(d) {
                Ok(s) => s.to_owned(),
                // Cut off in the middle of the last character
                Err(e) if e.error_len().is_none() => String::from_utf8_lossy(&d[..e.valid_up_to()]).into_owned(),
                Err(_) => d.iter().map(|&b| windows_1252(b)).collect(),
            }
        }
    };
    let strange = text.chars().take(4096).filter(|&c| c.is_control() && !matches!(c, '\n' | '\r' | '\t' | '\x0c' | '\x1b')).count();
    (!text.trim().is_empty() && strange * 50 <= text.len().min(4096)).then(|| text.replace("\r\n", "\n").replace('\r', "\n"))
}
fn windows_1252(b: u8) -> char {
    const HIGH: [char; 32] = ['€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ'];
    if (0x80..0xa0).contains(&b) { HIGH[b as usize - 0x80] } else { b as char }
}

fn matching(what: &str) -> Option<&'static str> {
    LANGS.iter().find(|(_, m)| m.split(' ').any(|m| m == what)).map(|(id, _)| *id)
}
/// For ```code``` in Markdown: "ts", "python", "c++"…
pub fn lang_named(name: &str) -> Option<&'static str> {
    let n = name.to_lowercase();
    let n = match n.as_str() {
        "shell" | "console" => "sh",
        "javascript" => "js",
        "typescript" => "ts",
        "python" => "py",
        "markdown" => "md",
        "golang" => "go",
        "c++" => "cpp",
        "c#" => "csharp",
        other => other,
    };
    LANGS.iter().find(|(id, _)| *id == n).map(|(id, _)| *id).or_else(|| matching(n))
}

/// Windows doesn't always say what the file is called. Then the text itself has to do.
pub fn lang_of(name: Option<&str>, text: &str) -> &'static str {
    let file = name.map(|n| n.rsplit(['\\', '/']).next().unwrap_or(n).to_lowercase());
    if let Some(file) = &file {
        let whole = LANGS.iter().find(|(_, m)| m.split(' ').any(|m| m.strip_prefix('=').is_some_and(|m| m.eq_ignore_ascii_case(file))));
        if let Some((id, _)) = whole {
            return id;
        }
        if let Some(id) = file.rsplit_once('.').and_then(|(_, ext)| matching(ext)) {
            return id;
        }
    }
    let head = text.trim_start();
    let line = |s: &str| text.lines().take(60).any(|l| l.trim_start().starts_with(s));
    let first = head.lines().next().unwrap_or("");
    match () {
        _ if first.starts_with("#!") && first.contains("python") => "py",
        _ if first.starts_with("#!") && (first.contains("node") || first.contains("bun")) => "js",
        _ if first.starts_with("#!") && first.contains("sh") => "sh",
        _ if head.starts_with("<?xml") || head.starts_with("<svg") => "xml",
        _ if head.starts_with("<?php") => "php",
        _ if head.starts_with('<') => "html",
        _ if head.starts_with(['{', '[']) && head[1..].trim_start().starts_with(['"', '{', '[', '}', ']']) => "json",
        _ if line("diff --git") || line("+++ ") => "diff",
        _ if line("#include") => "cpp",
        _ if line("package ") && line("func ") => "go",
        _ if line("using ") && line("namespace ") => "csharp",
        _ if line("def ") || line("from ") && line("import ") => "py",
        _ if line("fn ") || line("pub fn ") || line("use std") => "rust",
        _ if line("import ") || line("export ") || line("const ") || line("function ") => "ts",
        _ if line("# ") || line("## ") => "md",
        _ => "text",
    }
}
