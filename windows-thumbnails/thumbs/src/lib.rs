//! File Explorer previews of text and code files, drawn the way SuperLite shows them.

pub mod highlight;
pub mod render;
pub mod text;

mod com;

/// COLORS, LANGS and EXTENSIONS, from the app's source (build.rs).
pub mod app {
    include!(concat!(env!("OUT_DIR"), "/app.rs"));
}

pub use render::Image;

/// Only this much of a file is read. It's far more than fits in a preview.
pub const READ: usize = 64 << 10;

/// Draws a preview that fits in `size`×`size`, or `None` if this isn't text. `d` is the start of the file.
pub fn thumbnail(d: &[u8], name: Option<&str>, size: u32) -> Option<Image> {
    let text = text::decode(d)?;
    render::render(&text, text::lang_of(name, &text), size)
}
