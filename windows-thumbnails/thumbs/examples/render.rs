//! Draws previews to PNG files, the same way Explorer would get them.
//! cargo run --release --example render -- <size> <out folder> <file>...

use std::{env, fs, io::BufWriter, path::Path, time::Instant};

fn main() {
    let args: Vec<String> = env::args().collect();
    let [_, size, out, files @ ..] = &args[..] else {
        eprintln!("usage: render <size> <out folder> <file>...");
        std::process::exit(2);
    };
    fs::create_dir_all(out).unwrap();
    for file in files {
        let data = fs::read(file).expect("read the file");
        let t = Instant::now();
        let Some(img) = superlite_thumbs::thumbnail(&data[..data.len().min(superlite_thumbs::READ)], Some(file), size.parse().expect("a size")) else {
            println!("{file}: not text, so it keeps its icon");
            continue;
        };
        let name = Path::new(file).file_name().unwrap().to_string_lossy();
        println!("{name}: {:?}", t.elapsed());
        let rgba: Vec<u8> = img.bgra.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
        let mut enc = png::Encoder::new(BufWriter::new(fs::File::create(Path::new(out).join(format!("{name}.png"))).unwrap()), img.w, img.h);
        enc.set_color(png::ColorType::Rgba);
        enc.write_header().unwrap().write_image_data(&rgba).unwrap();
    }
}
