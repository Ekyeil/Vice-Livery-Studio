//! GTA VI texture packs (.ttpf): directory, tiling, decoding, encoding, and the
//! .dgtex replacement files that VODKA's vise-textures plugin loads.
use anyhow_lite::*;
use flate2::read::ZlibDecoder;
use rayon::prelude::*;
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

pub mod anyhow_lite {
    pub type Res<T> = Result<T, String>;
    pub fn e<E: std::fmt::Display>(what: &str) -> impl Fn(E) -> String + '_ {
        move |x| format!("{what}: {x}")
    }
}

pub const TILE: usize = 65536;
const PACKS: [&str; 3] = [
    "data/ttdb/vehicles/ttdb_vehicles.ttpf",
    "data/ttdb/vehicles/ttdb_vehicles_loose_0_1.ttpf",
    "data/ttdb/vehicles/ttdb_vehicles_loose_1_1.ttpf",
];

fn u32at(b: &[u8], o: usize) -> u32 { u32::from_le_bytes(b[o..o + 4].try_into().unwrap()) }
fn u64at(b: &[u8], o: usize) -> u64 { u64::from_le_bytes(b[o..o + 8].try_into().unwrap()) }

#[derive(Clone, Copy, Debug)]
pub struct Desc { pub w: usize, pub h: usize, pub mips: usize, pub fmt: u32, pub mode: u32, pub base: u64 }

impl Desc {
    fn parse(r: &[u8; 16]) -> Desc {
        let (a, b, c) = (u32at(r, 0), u32at(r, 4), u32at(r, 8));
        Desc {
            w: (a & 0x3FFF) as usize + 1,
            h: ((a >> 14) & 0x3FFF) as usize + 1,
            mips: ((a >> 28) + (b & 7)) as usize,
            fmt: (b >> 3) & 0x7F,
            mode: b >> 23,
            base: (c & 0x1F_FFFF) as u64 * 4096,
        }
    }
    pub fn element(&self) -> Option<usize> {
        match self.fmt { 71 | 72 | 80 => Some(8), 77 | 78 | 83 | 98 | 99 => Some(16), _ => None }
    }
    pub fn srgb(&self) -> bool { matches!(self.fmt, 72 | 78 | 99) }
    /// Formats this tool can write.
    pub fn writable(&self) -> bool { self.mode == 0 && matches!(self.fmt, 71 | 72 | 98 | 99) }
}

struct Chunk { off: u64, end: u64, va: u64, size: usize, codec: u8 }

struct Pack { path: PathBuf, rel: String, records: Vec<[u8; 16]>, index: HashMap<u64, usize>, chunks: Vec<Chunk> }

impl Pack {
    fn open(path: PathBuf, rel: &str) -> Res<Pack> {
        let bad = |w: &str| format!("{}: {w}", path.display());
        let mut f = File::open(&path).map_err(|x| bad(&x.to_string()))?;
        let mut head = [0u8; 16];
        f.read_exact(&mut head).map_err(|x| bad(&x.to_string()))?;
        if &head[..4] != b"RDS5" { return Err(bad("not a texture pack")); }
        let n = u32at(&head, 4) as usize;
        if !(3..=4_000_000).contains(&n) { return Err(bad("impossible chunk count")); }
        let mut rows = vec![0u8; n * 8];
        f.read_exact(&mut rows).map_err(|x| bad(&x.to_string()))?;
        let etpf = (24 + (n as u64 - 1) * 8 + 255) / 256 * 256;
        f.seek(SeekFrom::Start(etpf)).map_err(|x| bad(&x.to_string()))?;
        f.read_exact(&mut head).map_err(|x| bad(&x.to_string()))?;
        if &head[..4] != b"ETPF" || u32at(&head, 4) != 634 { return Err(bad("unsupported pack version")); }
        let count = u32at(&head, 8) as usize;
        if count == 0 || count > 1_000_000 { return Err(bad("impossible texture count")); }
        let mut list = vec![0u8; count * 24];
        f.read_exact(&mut list).map_err(|x| bad(&x.to_string()))?;
        let records: Vec<[u8; 16]> = (0..count).map(|i| list[i * 16..i * 16 + 16].try_into().unwrap()).collect();
        let index = (0..count).map(|i| (u64at(&list, count * 16 + i * 8), i)).collect();
        let row = |i: usize| u64at(&rows, i * 8);
        let mut chunks: Vec<Chunk> = (0..n - 1).map(|i| {
            let (a, b) = (row(i), row(i + 1));
            let va = ((a >> 30) & 0x3F_FFFF) * 4096;
            Chunk { off: (a & 0x3FF_FFFF) * 256, end: (b & 0x3FF_FFFF) * 256, va,
                size: (((b >> 30) & 0x3F_FFFF) * 4096).saturating_sub(va) as usize, codec: ((a >> 26) & 15) as u8 }
        }).filter(|c| c.size > 0 && c.end > c.off).collect();
        chunks.sort_by_key(|c| c.va);
        Ok(Pack { path, rel: rel.replace('/', "\\"), records, index, chunks })
    }

    /// Bytes [from, to) of the tiled allocation that starts at `base`.
    fn read(&self, base: u64, from: usize, to: usize) -> Res<Vec<u8>> {
        let (a, b) = (base + from as u64, base + to as u64);
        let mut out = vec![0u8; to - from];
        let mut got = 0;
        let mut f = File::open(&self.path).map_err(e("open pack"))?;
        let first = self.chunks.partition_point(|c| c.va + c.size as u64 <= a);
        for c in self.chunks[first..].iter().take_while(|c| c.va < b) {
            let mut z = vec![0u8; (c.end - c.off) as usize];
            f.seek(SeekFrom::Start(c.off)).map_err(e("seek"))?;
            f.read_exact(&mut z).map_err(e("read pack"))?;
            let mut x = Vec::with_capacity(c.size);
            match c.codec {
                8 => { ZlibDecoder::new(&z[..]).take(c.size as u64).read_to_end(&mut x).map_err(e("inflate"))?; }
                0 => x.extend_from_slice(&z[..c.size.min(z.len())]),
                k => return Err(format!("unknown compression {k}")),
            }
            if x.len() != c.size { return Err("truncated texture data".into()); }
            let (s, t) = (c.va.max(a), (c.va + c.size as u64).min(b));
            out[(s - a) as usize..(t - a) as usize].copy_from_slice(&x[(s - c.va) as usize..(t - c.va) as usize]);
            got += (t - s) as usize;
        }
        if got != out.len() { return Err("texture data is missing from the pack".into()); }
        Ok(out)
    }

    fn pieces(&self, base: u64, size: usize) -> Option<Vec<u32>> {
        let end = base + size as u64;
        let v: Vec<&Chunk> = self.chunks.iter().filter(|c| c.va < end && c.va + c.size as u64 > base).collect();
        (!v.is_empty() && v.len() <= 32 && v[0].va == base && v.iter().map(|c| c.size).sum::<usize>() == size)
            .then(|| v.iter().map(|c| c.size as u32).collect())
    }
}

// ---- 64 KiB tiling. Bit n of the address inside a tile comes from x bit k (k>0, k-1) or y bit k (k<0).
const SWZ8: [i32; 16] = [0, 0, 0, 1, -1, 2, 3, -2, -3, 4, -4, 5, -5, 6, -6, 7];
// Measured on the game's own BC7 data (50 166 unique blocks, all matching).
const SWZ16: [i32; 16] = [0, 0, 0, 0, 1, -1, 2, -2, -3, 3, -4, 4, -5, 5, -6, 6];

struct Level { across: usize, down: usize, stored: usize, tx: usize, ty: usize, offset: usize, region: usize }
pub struct Layout { el: usize, ta: usize, td: usize, levels: Vec<Level>, pub size: usize }

impl Layout {
    pub fn new(d: &Desc) -> Res<Layout> {
        let el = d.element().ok_or_else(|| format!("unsupported texture format {}", d.fmt))?;
        if d.mode != 0 { return Err("unsupported texture layout".into()); }
        let (bw, bh) = (d.w.div_ceil(4), d.h.div_ceil(4));
        let (ta, td) = if el == 8 { (128, 64) } else { (64, 64) };
        let size_of = |i: usize| (1.max((bw + (1 << i) - 1) >> i), 1.max((bh + (1 << i) - 1) >> i));
        let (mut levels, mut tail) = (Vec::new(), d.mips);
        for i in 0..d.mips {
            let (w, h) = size_of(i);
            if d.mips > 1 && w <= ta / 2 && h <= td && d.mips - i <= 12 { tail = i; break; }
            let (sa, sd) = (w.div_ceil(ta) * ta, h.div_ceil(td) * td);
            levels.push(Level { across: w, down: h, stored: sa, tx: 0, ty: 0, offset: 0, region: sa * sd * el });
        }
        let mut off = if tail < d.mips { TILE } else { 0 };
        for l in levels.iter_mut().rev() { l.offset = off; off += l.region; }
        let (gx, gy) = if el == 8 { (8, 4) } else { (4, 4) };
        for i in tail..d.mips {
            let entry = 11 - (i - tail);
            let place = if entry > 6 { 16usize << entry } else { entry << 8 };
            let (mut x, mut y) = (0, 0);
            for b in 0..6 { x |= ((place >> (9 + 2 * b)) & 1) << b; y |= ((place >> (8 + 2 * b)) & 1) << b; }
            let (w, h) = size_of(i);
            levels.push(Level { across: w, down: h, stored: ta, tx: x * gx, ty: y * gy, offset: 0, region: TILE });
        }
        Ok(Layout { el, ta, td, levels, size: off })
    }

    /// Calls f(linear offset, tiled offset within the level's region) for each block.
    fn walk(&self, i: usize, mut f: impl FnMut(usize, usize)) {
        let l = &self.levels[i];
        let pat = if self.el == 8 { &SWZ8 } else { &SWZ16 };
        let part = |v: usize, x: bool| pat.iter().enumerate().fold(0, |a, (b, &s)| {
            if (x && s > 0) || (!x && s < 0) { a | ((v >> (s.unsigned_abs() - 1)) & 1) << b } else { a }
        });
        let xs: Vec<usize> = (0..l.across).map(|x| part(x + l.tx, true)).collect();
        for y in 0..l.down {
            let (yp, row) = (part(y + l.ty, false), (y / self.td) * (l.stored / self.ta));
            for x in 0..l.across {
                f((y * l.across + x) * self.el, (row + x / self.ta) * TILE + (xs[x] | yp));
            }
        }
    }

    fn untile(&self, i: usize, region: &[u8]) -> Vec<u8> {
        let l = &self.levels[i];
        let mut out = vec![0u8; l.across * l.down * self.el];
        self.walk(i, |a, b| out[a..a + self.el].copy_from_slice(&region[b..b + self.el]));
        out
    }

    pub fn tile(&self, mips: &[Vec<u8>]) -> Vec<u8> {
        let mut out = vec![0u8; self.size];
        for (i, m) in mips.iter().enumerate() {
            let o = self.levels[i].offset;
            self.walk(i, |a, b| out[o + b..o + b + self.el].copy_from_slice(&m[a..a + self.el]));
        }
        out
    }
}

// ---- pixels
#[derive(Clone)]
pub struct Rgba { pub w: usize, pub h: usize, pub px: Vec<u8> }

fn decode(d: &Desc, w: usize, h: usize, blocks: &[u8]) -> Res<Rgba> {
    let el = d.element().unwrap();
    let (bw, pw) = (w.div_ceil(4), w.div_ceil(4) * 4);
    let ph = h.div_ceil(4) * 4;
    let mut px = vec![0u8; pw * ph * 4];
    let fmt = d.fmt;
    px.par_chunks_mut(pw * 16).enumerate().for_each(|(y, row)| for x in 0..bw {
        let b = &blocks[(y * bw + x) * el..][..el];
        let o = &mut row[x * 16..];
        match fmt {
            71 | 72 => bcdec_rs::bc1(b, o, pw * 4),
            77 | 78 => bcdec_rs::bc3(b, o, pw * 4),
            98 | 99 => bcdec_rs::bc7(b, o, pw * 4),
            _ => { // BC4/BC5: first channel shown as grey
                let mut g = [0u8; 16];
                bcdec_rs::bc4(&b[..8], &mut g, 4, false);
                for j in 0..4 { for i in 0..4 {
                    let q = j * pw * 4 + i * 4; let v = g[j * 4 + i];
                    o[q..q + 4].copy_from_slice(&[v, v, v, 255]);
                } }
            }
        }
    });
    if pw != w || ph != h {
        px = (0..h).flat_map(|y| px[y * pw * 4..y * pw * 4 + w * 4].to_vec()).collect();
    }
    Ok(Rgba { w, h, px })
}

fn encode(d: &Desc, im: &Rgba) -> Vec<u8> {
    // block encoders want multiples of 4: repeat the edge
    let (w, h) = (im.w.div_ceil(4) * 4, im.h.div_ceil(4) * 4);
    let padded: Vec<u8> = if (w, h) == (im.w, im.h) { im.px.clone() } else {
        (0..h).flat_map(|y| (0..w).flat_map(move |x| {
            let o = (y.min(im.h - 1) * im.w + x.min(im.w - 1)) * 4;
            [im.px[o], im.px[o + 1], im.px[o + 2], im.px[o + 3]]
        })).collect()
    };
    let rows = (h / 4).div_ceil(16).max(1); // 16 block rows per job
    let parts: Vec<Vec<u8>> = (0..rows).into_par_iter().map(|r| {
        let (y0, y1) = (r * 64, ((r + 1) * 64).min(h));
        let s = intel_tex_2::RgbaSurface { data: &padded[y0 * w * 4..y1 * w * 4], width: w as u32, height: (y1 - y0) as u32, stride: w as u32 * 4 };
        if d.element() == Some(8) { intel_tex_2::bc1::compress_blocks(&s) }
        else { intel_tex_2::bc7::compress_blocks(&intel_tex_2::bc7::alpha_basic_settings(), &s) }
    }).collect();
    parts.concat()
}

pub fn halve(im: &Rgba, srgb: bool) -> Rgba {
    let (w, h) = ((im.w / 2).max(1), (im.h / 2).max(1));
    let lin: Vec<f32> = (0..256).map(|i| { let c = i as f32 / 255.0;
        if !srgb { c } else if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) } }).collect();
    let back = |v: f32| -> u8 { let c = if !srgb { v } else if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
        (c * 255.0 + 0.5) as u8 };
    let mut px = vec![0u8; w * h * 4];
    px.par_chunks_mut(w * 4).enumerate().for_each(|(y, row)| for x in 0..w {
        let at = |dx: usize, dy: usize| ((y * 2 + dy).min(im.h - 1) * im.w + (x * 2 + dx).min(im.w - 1)) * 4;
        let q = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
        for c in 0..3 { row[x * 4 + c] = back(q.iter().map(|&o| lin[im.px[o + c] as usize]).sum::<f32>() / 4.0); }
        row[x * 4 + 3] = (q.iter().map(|&o| im.px[o + 3] as u32).sum::<u32>() + 2).div_euclid(4) as u8;
    });
    Rgba { w, h, px }
}

// ---- the game's packs
pub struct Library { packs: Vec<Pack> }

/// A replacement file found in the VODKA folder.
#[derive(Clone, Debug)]
pub struct Installed { pub path: PathBuf, pub key: u64 }

impl Library {
    pub fn open(game: &Path) -> Res<Library> {
        let packs = PACKS.iter().map(|r| Pack::open(game.join(r), r)).collect::<Res<Vec<_>>>()?;
        Ok(Library { packs })
    }
    fn find(&self, key: u64) -> Res<(&Pack, [u8; 16])> {
        self.packs.iter().find_map(|p| p.index.get(&key).map(|&i| (p, p.records[i])))
            .ok_or_else(|| format!("texture {key:016X} is not in the game's vehicle packs"))
    }
    pub fn has(&self, key: u64) -> bool { self.find(key).is_ok() }
    pub fn desc(&self, key: u64) -> Res<Desc> { Ok(Desc::parse(&self.find(key)?.1)) }

    /// The game's own image; `level` 0 is full size, each step halves it.
    pub fn stock(&self, key: u64, level: usize) -> Res<Rgba> {
        let (p, r) = self.find(key)?;
        let d = Desc::parse(&r);
        let lay = Layout::new(&d)?;
        let i = level.min(d.mips - 1);
        let l = &lay.levels[i];
        let region = p.read(d.base, l.offset, l.offset + l.region)?;
        decode(&d, (d.w >> i).max(1), (d.h >> i).max(1), &lay.untile(i, &region))
    }

    /// The image inside a replacement file.
    pub fn from_dgtex(path: &Path, level: usize) -> Res<Rgba> {
        let b = std::fs::read(path).map_err(e("read replacement"))?;
        if b.len() < 512 || &b[..4] != b"DGTX" { return Err("not a .dgtex file".into()); }
        let d = Desc::parse(b[24..40].try_into().unwrap());
        let lay = Layout::new(&d)?;
        if b.len() - 512 != lay.size { return Err("replacement file has an unexpected size".into()); }
        let i = level.min(d.mips - 1);
        let l = &lay.levels[i];
        decode(&d, (d.w >> i).max(1), (d.h >> i).max(1), &lay.untile(i, &b[512 + l.offset..512 + l.offset + l.region]))
    }

    /// Encodes an image for `key` and returns the bytes of its .dgtex file.
    pub fn build(&self, key: u64, im: &Rgba) -> Res<Vec<u8>> {
        let (p, rec) = self.find(key)?;
        let d = Desc::parse(&rec);
        if !d.writable() { return Err(format!("this texture's format ({}) cannot be written yet", d.fmt)); }
        if (im.w, im.h) != (d.w, d.h) { return Err(format!("image must be {}x{}", d.w, d.h)); }
        let lay = Layout::new(&d)?;
        let mut mips = vec![encode(&d, im)];
        let mut cur = im.clone();
        for _ in 1..d.mips { cur = halve(&cur, d.srgb()); mips.push(encode(&d, &cur)); }
        let data = lay.tile(&mips);
        let pieces = p.pieces(d.base, lay.size).ok_or("this texture shares its storage with another one")?;
        let mut h = vec![0u8; 512];
        h[..4].copy_from_slice(b"DGTX");
        for (o, v) in [(4, 2u32), (8, 1), (12, TILE as u32), (40, data.len() as u32), (44, pieces.len() as u32)] {
            h[o..o + 4].copy_from_slice(&v.to_le_bytes());
        }
        h[16..24].copy_from_slice(&key.to_le_bytes());
        h[24..40].copy_from_slice(&rec);
        let addr = u32at(&rec, 8) & !0x1F_FFFF; // the plugin assigns the address
        h[32..36].copy_from_slice(&addr.to_le_bytes());
        for (i, v) in pieces.iter().enumerate() { h[48 + i * 4..52 + i * 4].copy_from_slice(&v.to_le_bytes()); }
        h[176..178].copy_from_slice(&(p.rel.len() as u16).to_le_bytes());
        h[178..178 + p.rel.len()].copy_from_slice(p.rel.as_bytes());
        h.extend_from_slice(&data);
        Ok(h)
    }
}

/// Every active replacement under VODKA's mods/textures.
pub fn scan_installed(root: &Path) -> Vec<Installed> {
    let (mut out, mut dirs) = (Vec::new(), vec![root.to_path_buf()]);
    while let Some(d) = dirs.pop() {
        for p in std::fs::read_dir(d).into_iter().flatten().flatten().map(|x| x.path()) {
            if p.is_dir() { dirs.push(p); continue; }
            if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("dgtex")) { continue; }
            let mut h = [0u8; 24];
            if File::open(&p).and_then(|mut f| f.read_exact(&mut h)).is_ok() && &h[..4] == b"DGTX" && u32at(&h, 8) == 1 {
                out.push(Installed { path: p, key: u64at(&h, 16) });
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn lib() -> Library { Library::open(Path::new(&std::env::var("GAME").unwrap())).unwrap() }

    /// Needs GAME and DDS (a folder of <key>.dds exported by another tool from the same packs).
    #[test]
    fn untiling_matches_reference() {
        let l = lib(); let (mut n, mut bad) = (0, 0);
        for f in std::fs::read_dir(std::env::var("DDS").unwrap()).unwrap().flatten() {
            let key = u64::from_str_radix(f.path().file_stem().unwrap().to_str().unwrap(), 16).unwrap();
            let dds = std::fs::read(f.path()).unwrap(); let dds = &dds[if &dds[84..88] == b"DX10" { 148 } else { 128 }..];
            let (p, r) = l.find(key).unwrap(); let d = Desc::parse(&r); let lay = Layout::new(&d).unwrap();
            let raw = p.read(d.base, 0, lay.size).unwrap();
            let mips: Vec<Vec<u8>> = (0..d.mips).map(|i| { let v = &lay.levels[i]; lay.untile(i, &raw[v.offset..v.offset + v.region]) }).collect();
            let all = mips.concat();
            if all != dds { let q = all.iter().zip(dds).position(|(a, b)| a != b); println!("DIFF {key:016X} {d:?} at {q:?} of {} vs {}", all.len(), dds.len()); bad += 1; continue; }
            let again = lay.tile(&mips); // tail padding aside, tiling is the inverse
            let back: Vec<Vec<u8>> = (0..d.mips).map(|i| { let v = &lay.levels[i]; lay.untile(i, &again[v.offset..v.offset + v.region]) }).collect();
            assert!(back == mips); n += 1;
        }
        println!("{n} textures"); assert!(n > 3 && bad == 0);
    }

    /// Needs CAT (a catalog.json): range of each channel in every recolourable design.
    #[test]
    fn design_channels() {
        use rayon::prelude::*;
        let l = lib(); let c: serde_json::Value = serde_json::from_slice(&std::fs::read(std::env::var("CAT").unwrap()).unwrap()).unwrap();
        let mut k: Vec<(String, String)> = c["vehicles"].as_array().unwrap().iter().flat_map(|v| v["liveries"].as_array().unwrap()).filter(|x| x["diffuse"] == "")
            .map(|x| (x["mask"].as_str().unwrap().to_string(), x["names"][0]["en"].to_string())).collect(); k.sort(); k.dedup_by(|a, b| a.0 == b.0);
        let r: Vec<_> = k.par_iter().map(|(m, n)| { let i = l.stock(u64::from_str_radix(m, 16).unwrap(), 3).unwrap();
            let q: Vec<(u8, u8)> = (0..4).map(|c| i.px.chunks_exact(4).fold((255, 0), |a, p| (a.0.min(p[c]), a.1.max(p[c])))).collect(); (m, n, q) }).collect();
        let blank: Vec<_> = r.iter().filter(|x| x.2[0].1.max(x.2[1].1) < 140).collect();
        println!("{} designs, {} without a visible shape in R/G", r.len(), blank.len());
        for b in blank.iter().take(25) { println!("{b:?}"); }
        for b in r.iter().step_by(40) { println!("sample {b:?}"); }
    }

    /// Which averaging the game's own mips were made with.
    #[test]
    fn mip_filter() {
        let l = lib();
        for key in [0x1E943E9494843FD3u64, 0xF347E80CE4C06AF7, 0xD927AAA97C351581] {
            for srgb in [true, false] {
                let mut a = l.stock(key, 0).unwrap(); for _ in 0..3 { a = halve(&a, srgb); }
                let b = l.stock(key, 3).unwrap();
                let mse = a.px.iter().zip(&b.px).map(|(a, b)| (*a as f64 - *b as f64).powi(2)).sum::<f64>() / a.px.len() as f64;
                println!("{key:016X} linear-light={srgb} mse {mse:.2}");
            }
        }
    }

    #[test]
    fn build_then_read_back() {
        let l = lib();
        for key in [0x1E943E9494843FD3u64, 0xD927AAA97C351581] {
            let a = l.stock(key, 0).unwrap(); let f = l.build(key, &a).unwrap();
            let p = std::env::temp_dir().join(format!("ls_test_{key:x}.dgtex")); std::fs::write(&p, &f).unwrap();
            for lv in [0, 3, 6] {
                let mut x = a.clone(); for _ in 0..lv { x = halve(&x, l.desc(key).unwrap().srgb()); }
                let y = Library::from_dgtex(&p, lv).unwrap();
                let mse = x.px.iter().zip(&y.px).map(|(a, b)| (*a as f64 - *b as f64).powi(2)).sum::<f64>() / x.px.len() as f64;
                println!("{key:016X} level {lv} mse {mse:.3}"); assert!(mse < 150.0); // compression noise; a misplaced mip gives thousands
            }
            let _ = std::fs::remove_file(p);
        }
    }
}
