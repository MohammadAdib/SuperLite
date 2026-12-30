//! Draws the first lines of a file as the app would show them: a dark card with rounded corners, line numbers and
//! colored text. Drawn a few times larger than asked and scaled down, so small letters keep their shape.

use std::ffi::c_void;

use windows::core::{HSTRING, PCWSTR};
use windows::Win32::Foundation::{COLORREF, RECT};
use windows::Win32::Graphics::Gdi::*;

use crate::app::COLORS;
use crate::highlight::{highlight, Tok};

/// Straight-alpha BGRA, top-down rows.
pub struct Image {
    pub w: u32,
    pub h: u32,
    pub bgra: Vec<u8>,
}

/// More lines than this are never shown.
const MAX_LINES: usize = 60;
const TAB: usize = 4;

fn color(name: &str) -> u32 {
    COLORS.iter().find(|(n, _)| *n == name).map_or(0xdde2ee, |(_, c)| *c)
}
fn colorref(rgb: u32) -> COLORREF {
    COLORREF((rgb & 0xff) << 16 | rgb & 0xff00 | rgb >> 16)
}
fn mix(a: u32, b: u32, t: f32) -> u32 {
    [16, 8, 0].iter().fold(0, |out, s| {
        let (x, y) = ((a >> s & 0xff) as f32, (b >> s & 0xff) as f32);
        out | ((x + (y - x) * t).round() as u32) << s
    })
}
/// Chinese, Japanese and Korean characters and emoji take up two columns.
fn columns(c: char) -> usize {
    matches!(c as u32, 0x1100..=0x115f | 0x2e80..=0xa4cf | 0xac00..=0xd7a3 | 0xf900..=0xfaff | 0xfe30..=0xfe6f | 0xff00..=0xff60 | 0xffe0..=0xffe6 | 0x1f300..=0x1faff | 0x20000..=0x3fffd) as usize + 1
}

/// A row of the preview: its line number, unless it carries on the line above, and its characters.
type Row = (Option<usize>, Vec<(char, Tok)>);

fn rows(text: &str, lang: &str, wrap: Option<usize>) -> Vec<Row> {
    // Whole lines, but not much more than can be seen: one line can be the whole file
    let mut chars = Vec::new();
    for line in text.split('\n').take(MAX_LINES) {
        chars.extend(line.chars().take(4000));
        chars.push('\n');
    }
    let toks = highlight(lang, &chars);
    let mut out: Vec<Row> = vec![(Some(1), vec![])];
    let mut number = 1;
    let mut col = 0;
    for (&c, &tok) in chars.iter().zip(&toks) {
        match c {
            '\n' => {
                number += 1;
                col = 0;
                out.push((Some(number), vec![]));
            }
            '\t' => {
                let n = TAB - col % TAB;
                col += n;
                out.last_mut().unwrap().1.extend(std::iter::repeat_n((' ', tok), n));
            }
            c if c.is_control() || c == '\u{feff}' || c == '\u{200b}' => {}
            c => {
                if wrap.is_some_and(|w| col + columns(c) > w) {
                    // Breaks after the last space, if there's one nearby
                    let row = &mut out.last_mut().unwrap().1;
                    let at = row.iter().rposition(|x| x.0 == ' ').filter(|&at| c != ' ' && row.len() - at < 16 && at > 0).map_or(row.len(), |at| at + 1);
                    let rest = row.split_off(at);
                    col = rest.iter().map(|x| columns(x.0)).sum();
                    out.push((None, rest));
                    if c == ' ' {
                        continue;
                    }
                }
                col += columns(c);
                out.last_mut().unwrap().1.push((c, tok));
            }
        }
    }
    while out.last().is_some_and(|r| r.1.iter().all(|x| x.0 == ' ')) {
        out.pop();
    }
    out
}

/// GDI objects, freed when done.
struct Canvas {
    dc: HDC,
    bitmap: HBITMAP,
    bits: *mut u32,
    fonts: Vec<HFONT>,
}
impl Canvas {
    fn new(w: i32, h: i32) -> Option<Self> {
        unsafe {
            let dc = CreateCompatibleDC(None);
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
                ..Default::default()
            };
            let mut bits: *mut c_void = std::ptr::null_mut();
            let Ok(bitmap) = CreateDIBSection(Some(dc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) else {
                let _ = DeleteDC(dc);
                return None;
            };
            SelectObject(dc, HGDIOBJ(bitmap.0));
            SetBkMode(dc, TRANSPARENT);
            Some(Self { dc, bitmap, bits: bits as *mut u32, fonts: vec![] })
        }
    }
    fn font(&mut self, name: &str, px: i32, bold: bool, italic: bool) -> HFONT {
        let weight = if bold { 700 } else { 400 };
        let f = unsafe {
            CreateFontW(-px, 0, 0, 0, weight, italic as u32, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, ANTIALIASED_QUALITY, (FIXED_PITCH.0 | FF_MODERN.0) as u32, &HSTRING::from(name))
        };
        self.fonts.push(f);
        f
    }
}
impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteDC(self.dc);
            let _ = DeleteObject(HGDIOBJ(self.bitmap.0));
            for f in &self.fonts {
                let _ = DeleteObject(HGDIOBJ(f.0));
            }
        }
    }
}

pub fn render(text: &str, lang: &str, size: u32) -> Option<Image> {
    let size = size.clamp(16, 1024);
    let scale = (1536 / size).clamp(1, 8);
    let px = size * scale;
    let lines = text.lines().take(MAX_LINES).count();

    // Fewer, larger lines when the preview is small or the file is short
    let most = if size >= 200 { 17.0 } else { 12.0 };
    let shown = (lines as f32 + 0.5).clamp(10.5, most);
    let pad = px as f32 * 0.05;
    let line = (px as f32 - 2.0 * pad) / shown;
    let em = (line * 0.74).round() as i32;

    let mut g = Canvas::new(px as i32, px as i32)?;
    let bg = color("bg");
    let pixels = unsafe { std::slice::from_raw_parts_mut(g.bits, (px * px) as usize) };
    pixels.fill(bg);

    let regular = g.font("Consolas", em, false, false);
    let bold = g.font("Consolas", em, true, false);
    let italic = g.font("Consolas", em, false, true);
    // For what Consolas doesn't have
    let others: Vec<HFONT> = ["Microsoft YaHei", "Malgun Gothic", "Segoe UI", "Segoe UI Symbol", "Segoe UI Emoji"].iter().map(|f| g.font(f, em * 9 / 10, false, false)).collect();
    let cell = unsafe {
        SelectObject(g.dc, HGDIOBJ(regular.0));
        let mut m = TEXTMETRICW::default();
        let _ = GetTextMetricsW(g.dc, &mut m);
        m.tmAveCharWidth
    };

    let digits = lines.min(shown.ceil() as usize).max(1).ilog10() as i32 + 1;
    let gutter = if size >= 64 { pad as i32 + digits * cell } else { 0 };
    let left = if gutter > 0 { gutter + cell * 3 / 2 } else { pad as i32 };
    let across = ((px as f32 - pad * 0.6 - left as f32) / cell as f32).max(4.0) as usize;
    // Prose is wrapped, and so is a file that's all on one line. Code is cut off at the side, as in the app.
    let wrap = matches!(lang, "text" | "md" | "latex") || lines < 3;
    let rows = rows(text, lang, wrap.then_some(across));

    for (n, (number, chars)) in rows.iter().take(shown.ceil() as usize + 1).enumerate() {
        let y = (pad + n as f32 * line + (line - em as f32 * 1.17) / 2.0).round() as i32;
        if gutter > 0 {
            if let Some(number) = number {
                let s: Vec<u16> = number.to_string().encode_utf16().collect();
                let dx = vec![cell; s.len()];
                unsafe {
                    SelectObject(g.dc, HGDIOBJ(regular.0));
                    SetTextColor(g.dc, colorref(mix(bg, color("dim"), 0.75)));
                    let _ = ExtTextOutW(g.dc, gutter - s.len() as i32 * cell, y, ETO_OPTIONS(0), None, PCWSTR(s.as_ptr()), s.len() as u32, Some(dx.as_ptr()));
                }
            }
        }
        // Runs of one color, on a grid
        let (mut i, mut col) = (0, 0);
        while i < chars.len() && col < across + 1 {
            let tok = chars[i].1;
            let mut run: Vec<u16> = vec![];
            let mut e = i;
            while e < chars.len() && chars[e].1 == tok && (chars[e].0 as u32) < 0x2000 && run.len() + col < across + 1 {
                run.push(chars[e].0 as u16);
                e += 1;
            }
            let x = left + col as i32 * cell;
            unsafe {
                SetTextColor(g.dc, colorref(color(tok.name())));
                if run.is_empty() {
                    let mut buf = [0u16; 2];
                    let s = chars[i].0.encode_utf16(&mut buf);
                    let has = |f: &HFONT| {
                        SelectObject(g.dc, HGDIOBJ(f.0));
                        let mut glyphs = [0u16; 2];
                        s.len() == 1 && GetGlyphIndicesW(g.dc, PCWSTR(s.as_ptr()), 1, glyphs.as_mut_ptr(), GGI_MARK_NONEXISTING_GLYPHS) != u32::MAX && glyphs[0] != 0xffff
                    };
                    if !has(&regular) && !others.iter().any(has) {
                        SelectObject(g.dc, HGDIOBJ(others[others.len() - 1].0));
                    }
                    let _ = ExtTextOutW(g.dc, x, y, ETO_OPTIONS(0), None, PCWSTR(s.as_ptr()), s.len() as u32, None);
                    col += columns(chars[i].0);
                    i += 1;
                } else {
                    let font = match tok {
                        Tok::Comment | Tok::Quote => italic,
                        Tok::Heading => bold,
                        _ => regular,
                    };
                    SelectObject(g.dc, HGDIOBJ(font.0));
                    let dx = vec![cell; run.len()];
                    let _ = ExtTextOutW(g.dc, x, y, ETO_OPTIONS(0), None, PCWSTR(run.as_ptr()), run.len() as u32, Some(dx.as_ptr()));
                    if tok == Tok::Link {
                        let brush = CreateSolidBrush(colorref(color(tok.name())));
                        let under = y + em * 11 / 10;
                        FillRect(g.dc, &RECT { left: x, top: under, right: x + run.len() as i32 * cell, bottom: under + (em / 14).max(1) }, brush);
                        let _ = DeleteObject(HGDIOBJ(brush.0));
                    }
                    col += run.len();
                    i = e;
                }
            }
        }
    }
    unsafe {
        let _ = GdiFlush();
    }
    Some(card(pixels, px, size, scale))
}

/// Scales down, and rounds the corners with a thin outline like the app's own cards have.
fn card(pixels: &[u32], px: u32, size: u32, scale: u32) -> Image {
    // Averaged as light, not as numbers, or thin bright strokes on a dark background come out too faint
    let light: Vec<f32> = (0..256).map(|v| (v as f32 / 255.0).powf(1.8)).collect();
    let back = |v: f32| v.powf(1.0 / 1.8) * 255.0;
    let edge = color("line-2");
    let radius = size as f32 * 0.075;
    let thick = (size as f32 / 256.0).max(1.0);
    let n = (scale * scale) as f32;
    let mut bgra = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..size {
        for x in 0..size {
            let mut sum = [0f32; 3];
            for v in y * scale..(y + 1) * scale {
                for u in x * scale..(x + 1) * scale {
                    let p = pixels[(v * px + u) as usize];
                    for (s, shift) in sum.iter_mut().zip([0, 8, 16]) {
                        *s += light[(p >> shift & 0xff) as usize];
                    }
                }
            }
            // How far this pixel is inside the rounded edge
            let half = size as f32 / 2.0;
            let (dx, dy) = ((x as f32 + 0.5 - half).abs() - half + radius, (y as f32 + 0.5 - half).abs() - half + radius);
            let inside = radius - (dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0));
            let line = (thick + 0.5 - inside).clamp(0.0, 1.0);
            for (s, shift) in sum.iter().zip([0, 8, 16]) {
                let v = back(s / n);
                bgra.push((v + ((edge >> shift & 0xff) as f32 - v) * line).round() as u8);
            }
            bgra.push(((inside + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8);
        }
    }
    Image { w: size, h: size, bgra }
}
