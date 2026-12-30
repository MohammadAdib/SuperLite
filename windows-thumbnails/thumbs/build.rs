//! Takes the colors and the list of languages from the app itself, so previews always match it.

use std::fmt::Write;
use std::path::PathBuf;
use std::{env, fs};

fn main() {
    let src = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../src");
    let read = |name: &str| {
        println!("cargo:rerun-if-changed={}", src.join(name).display());
        fs::read_to_string(src.join(name)).unwrap_or_else(|e| panic!("{name}: {e}"))
    };
    let mut out = String::new();

    // style.css: `.theme-bolt { --bg: #0d0f16; --c-comment: #69738d; … }`
    let css = read("style.css");
    let theme = css.split(".theme-bolt {").nth(1).and_then(|s| s.split('}').next()).expect("theme-bolt in style.css");
    out.push_str("/// Name and 0xRRGGBB, from the app's default theme.\npub const COLORS: &[(&str, u32)] = &[\n");
    for d in theme.split(';') {
        let Some((name, value)) = d.split_once(':') else { continue };
        let (Some(name), Some(hex)) = (name.trim().strip_prefix("--"), value.trim().strip_prefix('#')) else { continue };
        writeln!(out, "    ({name:?}, 0x{hex}),").unwrap();
    }
    out.push_str("];\n");

    // languages.ts: `L('id', 'Name', 'ext ext =File', …`
    let mut exts = vec![];
    out.push_str("/// Language, and its extensions (or whole file names, with a leading \"=\").\npub const LANGS: &[(&str, &str)] = &[\n");
    for line in read("languages.ts").lines() {
        let Some(at) = line.find("L('").filter(|at| line[..*at].trim().is_empty() || line.contains("PLAIN = L(")) else { continue };
        let quoted: Vec<&str> = line[at..].split('\'').collect();
        let (id, matches) = (quoted[1], quoted[5]);
        writeln!(out, "    ({id:?}, {matches:?}),").unwrap();
        exts.extend(matches.split(' ').filter(|m| !m.starts_with('=')).map(str::to_owned));
    }
    out.push_str("];\n");
    assert!(exts.len() > 100, "only {} extensions found in languages.ts", exts.len());

    // An SVG is a picture. Its preview should be too, and this one would be code.
    exts.retain(|e| e != "svg");
    let mut seen = std::collections::HashSet::new();
    exts.retain(|e| seen.insert(e.clone()));
    writeln!(out, "/// File types to draw previews for.\npub const EXTENSIONS: &[&str] = &{exts:?};").unwrap();

    fs::write(PathBuf::from(env::var("OUT_DIR").unwrap()).join("app.rs"), out).unwrap();
}
