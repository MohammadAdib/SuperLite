//! Compares the colors with the app's own, recorded as {"lang", "text", "classes": [one per UTF-16 unit]}.
//! cargo run --release --example score -- <recording.json>... [-v]

use superlite_thumbs::highlight::highlight;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let verbose = args.iter().any(|a| a == "-v");
    let (mut good, mut all) = (0, 0);
    for file in args.iter().filter(|a| *a != "-v") {
        let v: serde_json::Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
        let text: Vec<char> = v["text"].as_str().unwrap().chars().collect();
        let mut classes = v["classes"].as_array().unwrap().iter().map(|c| c.as_str().unwrap());
        // The default color goes by two names
        let want: Vec<&str> = text.iter().map(|c| { let k = classes.nth(c.len_utf16() - 1).unwrap(); if k == "var" { "text" } else { k } }).collect();
        let got = highlight(v["lang"].as_str().unwrap(), &text);
        let (mut ok, mut n, mut wrong) = (0, 0, std::collections::BTreeMap::<String, usize>::new());
        let mut i = 0;
        while i < text.len() {
            if text[i].is_whitespace() { i += 1; continue }
            let same = |j: usize| got[j].name().trim_start_matches("c-") == want[j];
            n += 1;
            if same(i) { ok += 1; i += 1; continue }
            let e = (i..text.len()).find(|&j| text[j].is_whitespace() || same(j) || want[j] != want[i] || got[j] != got[i]).unwrap_or(text.len());
            n += e - i - 1;
            *wrong.entry(format!("{}→{} {}", want[i], got[i].name().trim_start_matches("c-"), text[i..e].iter().collect::<String>())).or_default() += e - i;
            i = e;
        }
        good += ok;
        all += n;
        println!("{:5.1}%  {}", 100.0 * ok as f32 / n as f32, file.rsplit(['/', '\\']).next().unwrap());
        if verbose {
            let mut w: Vec<_> = wrong.into_iter().collect();
            w.sort_by_key(|x| std::cmp::Reverse(x.1));
            println!("        {}", w.iter().take(12).map(|x| x.0.as_str()).collect::<Vec<_>>().join("  ·  "));
        }
    }
    println!("{:5.1}%  of all characters (spaces aside) have the app's color", 100.0 * good as f32 / all as f32);
}
