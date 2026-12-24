//! Builds the livery catalogue from the player's own game files, through openrage-cli.
//! livery -> feature -> vehicle mod -> item id -> catalogue label -> text shown in the menu.
use crate::tex::anyhow_lite::*;
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const VERSION: u32 = 7;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Name {
    pub en: String,
    pub fr: String,
    #[serde(default)]
    pub zh: String,
}

impl Name {
    fn localized(en: String, fr: Option<&String>, zh: Option<&String>) -> Self {
        let translated = |s: Option<&String>| s.filter(|v| !v.is_empty()).unwrap_or(&en).clone();
        Self { fr: translated(fr), zh: translated(zh), en }
    }
}

/// One image (or one recolourable design) with every menu entry that uses it.
#[derive(Serialize, Deserialize, Clone)]
pub struct Livery { pub diffuse: String, pub mask: String, pub names: Vec<Name>, pub entries: usize, pub offer: Offer, pub looks: Vec<Look> }

/// Whether the game sells it. state: 0 = no workshop offers it, 1 = has to be unlocked, 2 = offered from the start.
/// shops: numbers of the workshop kinds that offer it.
#[derive(Serialize, Deserialize, Clone, Default, PartialEq)]
pub struct Offer { pub state: u8, pub shops: Vec<u8> }
impl Offer {
    fn add(&mut self, o: &Offer) {
        self.state = self.state.max(o.state);
        self.shops.extend(&o.shops); self.shops.sort(); self.shops.dedup();
    }
}

/// One menu entry of a recolourable design: the same mask with its own starting colours.
#[derive(Serialize, Deserialize, Clone)]
pub struct Look { pub names: Vec<Name>, pub offer: Offer, pub colors: String }

#[derive(Serialize, Deserialize, Clone)]
pub struct Vehicle { pub id: String, pub name: Name, pub archive: Option<String>, pub liveries: Vec<Livery> }

#[derive(Serialize, Deserialize, Clone)]
pub struct Catalog { pub version: u32, pub signature: String, pub vehicles: Vec<Vehicle> }

pub struct Tool { pub exe: PathBuf, pub game: PathBuf, pub names: Option<PathBuf> }

impl Tool {
    pub fn run(&self, args: &[&str]) -> Res<String> {
        let mut c = Command::new(&self.exe);
        c.args(args).arg("--exe").arg(self.game.join("game_scarlett_master.exe"));
        if let Some(n) = &self.names { c.arg("--names").arg(n); }
        let o = c.creation_flags(0x0800_0000).output().map_err(e("openrage-cli"))?;
        if !o.status.success() {
            let t = String::from_utf8_lossy(&o.stderr);
            return Err(format!("openrage-cli: {}", t.lines().find(|l| l.contains("rror")).unwrap_or("failed")));
        }
        Ok(String::from_utf8_lossy(&o.stdout).into_owned())
    }
    /// Exports what lies under a path of the install, and returns the folder it landed in.
    pub fn export(&self, under: &str, out: &Path) -> Res<PathBuf> {
        let o = out.to_string_lossy();
        self.run(&["rpf9", "export", &self.game.to_string_lossy(), "--out", &o, "--under", under, "--overwrite"])?;
        let p = out.join(under);
        if p.exists() { return Ok(p); }
        let (dir, stem) = (p.parent().unwrap().to_path_buf(), p.file_name().unwrap().to_string_lossy().into_owned());
        std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|f| f.path())
            .find(|f| f.file_name().unwrap().to_string_lossy().starts_with(&format!("{stem}.")))
            .ok_or_else(|| format!("{under} was not found in the game"))
    }
}

pub fn joaat(s: &str) -> u32 {
    let mut h = 0u32;
    for c in s.to_ascii_lowercase().bytes() { h = h.wrapping_add(c as u32); h = h.wrapping_add(h << 10); h ^= h >> 6; }
    h = h.wrapping_add(h << 3); h ^= h >> 11; h.wrapping_add(h << 15)
}

/// 64-bit name hash of the game: MurmurHash3 x64-128, seed 0, low half.
pub fn name64(s: &str) -> u64 {
    let d = s.to_ascii_lowercase().replace('\\', "/").into_bytes();
    let (c1, c2) = (0x87C3_7B91_1142_53D5u64, 0x4CF5_AD43_2745_937Fu64);
    let (mut h1, mut h2) = (0u64, 0u64);
    let mix1 = |k: u64| k.wrapping_mul(c1).rotate_left(31).wrapping_mul(c2);
    let mix2 = |k: u64| k.wrapping_mul(c2).rotate_left(33).wrapping_mul(c1);
    let rd = |b: &[u8]| { let mut a = [0u8; 8]; a[..b.len()].copy_from_slice(b); u64::from_le_bytes(a) };
    let it = d.chunks_exact(16); let t = it.remainder();
    for b in it {
        h1 = (h1 ^ mix1(rd(&b[..8]))).rotate_left(27).wrapping_add(h2).wrapping_mul(5).wrapping_add(0x52DC_E729);
        h2 = (h2 ^ mix2(rd(&b[8..]))).rotate_left(31).wrapping_add(h1).wrapping_mul(5).wrapping_add(0x3849_5AB5);
    }
    if t.len() > 8 { h2 ^= mix2(rd(&t[8..])); }
    if !t.is_empty() { h1 ^= mix1(rd(&t[..t.len().min(8)])); }
    h1 ^= d.len() as u64; h2 ^= d.len() as u64;
    h1 = h1.wrapping_add(h2); h2 = h2.wrapping_add(h1);
    let f = |mut k: u64| { k ^= k >> 33; k = k.wrapping_mul(0xFF51_AFD7_ED55_8CCD); k ^= k >> 33; k = k.wrapping_mul(0xC4CE_B9FE_1A85_EC53); k ^ (k >> 33) };
    f(h1).wrapping_add(f(h2))
}

/// Changes when a game update replaces the archives the catalogue is read from.
pub fn signature(game: &Path) -> String {
    ["packs.rpf", "data.rpf", "levels.rpf", "pack/story000/story000.rpf", "data/ttdb/vehicles/ttdb_vehicles_loose_1_1.ttpf"].iter()
        .map(|f| std::fs::metadata(game.join(f)).map(|m| m.len()).unwrap_or(0).to_string()).collect::<Vec<_>>().join("-")
}

fn hex(s: &str) -> u32 { u32::from_str_radix(s, 16).unwrap_or(0) }

#[derive(Default)]
struct Part { liveries: Vec<(u64, u64, u32, Option<Slots>)>, ids: HashSet<u64>, features: Vec<(u32, u32)>, mods: Vec<(u32, u64, Vec<u32>)>, colors: Vec<(u32, u32)> }

/// Colours of a design. A mask has 16 zones; slot z is what lies under zone z and slot 16+z what lies over it.
/// Each slot has up to three tones, picked by the green channel (middle, dark, bright).
struct Slots { tones: [Vec<u32>; 3], car: u32, blend: u32, multi: u32 }
const UNSET: u32 = 0x9872324C;

fn parse_slots(b: &str) -> Slots {
    let bits = |k: &str| b.find(&format!("<{k} value=\"")).and_then(|a| b[a..].split('"').nth(1)?.parse().ok()).unwrap_or(0u32);
    let list = |k: &str| -> Vec<u32> {
        let Some(a) = b.find(&format!("<{k}>")) else { return vec![] };
        let z = b[a..].find(&format!("</{k}>")).map_or(b.len(), |z| a + z);
        b[a..z].split("<albedoPalette").skip(1).map(|x| x.strip_prefix('>').and_then(|x| x.split('<').next())
            .map_or(UNSET, |x| x.strip_prefix("hash_").map_or_else(|| joaat(x), hex))).collect()
    };
    Slots { tones: [list("liveryMaterials"), list("hash_984CB76A"), list("hash_877C2010")], car: bits("hash_3B97F9DA"), blend: bits("hash_825BDF52"), multi: bits("hash_75C34D79") }
}

/// 32 slots joined by '.', each "main", or "main_dark_bright"; x = the car's own paint.
fn colors(s: &Slots, table: &HashMap<u32, u32>) -> String {
    let tone = |t: usize, i: usize| match s.tones[t].get(i) {
        None | Some(&UNSET) => "x".to_string(),
        Some(h) => table.get(h).map_or("808080".into(), |c| format!("{:02X}{:02X}{:02X}", c & 255, c >> 8 & 255, c >> 16 & 255)),
    };
    let slot = |i: usize| {
        let main = if s.car >> i & 1 == 1 { "x".into() } else { tone(0, i) };
        if s.multi >> i & 1 == 1 { format!("{main}_{}_{}", tone(1, i), tone(2, i)) } else { main }
    };
    // without blending the whole zone takes the colour that lies over it
    (0..32).map(|i| slot(if i < 16 && s.blend >> (i + 16) & 1 == 0 { i + 16 } else { i })).collect::<Vec<_>>().join(".")
}

fn parse_metadata(t: &str, has: &impl Fn(u64) -> bool) -> Option<Part> {
    if t.contains("\"hash_F1379639\"") {
        let c = Regex::new(r#"<name>(?:hash_)?(\w+)</name>[^/]*/>\s*<albedoPage[^>]*>\s*<colour value="(\d+)""#).unwrap();
        let raw = Regex::new(r"^[0-9A-F]{8}$").unwrap();
        return Some(Part { colors: c.captures_iter(t).map(|c| (if raw.is_match(&c[1]) { hex(&c[1]) } else { joaat(&c[1]) }, c[2].parse::<u32>().unwrap_or(0))).collect(), ..Default::default() });
    }
    let (liv, kit) = (t.contains("\"hash_B07176AB\""), t.contains("CVehicleModData") || t.contains("<hash_5EB5E655>"));
    if !liv && !kit { return None; }
    let mut p = Part::default();
    if liv {
        let num = Regex::new(r#"(\w+) value="(\d+)""#).unwrap();
        let name = Regex::new(r"<name>hash_(\w+)").unwrap();
        for whole in t.split("<Item type=\"hash_B07176AB\">").skip(1) {
            let b = &whole[..whole.find("</hash_AF45AAEB>").unwrap_or(whole.len().min(1500))];
            let get = |k: &str| num.captures_iter(b).find(|c| &c[1] == k).and_then(|c| c[2].parse().ok()).unwrap_or(0u64);
            let (d, m) = (get("diffuseTexture"), get("hash_8AA8268C"));
            p.liveries.push((d, m, name.captures(b).map_or(0, |c| hex(&c[1])), (!has(d) && has(m)).then(|| parse_slots(whole))));
        }
        let big = Regex::new(r#"value="(\d{15,20})"|hash_([0-9A-F]{16})\b"#).unwrap();
        p.ids = big.captures_iter(t).filter_map(|c| c.get(1).map_or_else(|| u64::from_str_radix(&c[2], 16).ok(), |m| m.as_str().parse().ok())).collect();
    }
    if kit {
        let f = Regex::new(r"<name>hash_(\w+)</name>\s*<hash_5EB5E655>hash_(\w+)<").unwrap();
        p.features = f.captures_iter(t).map(|c| (hex(&c[2]), hex(&c[1]))).collect();
        let (item, feat) = (Regex::new(r"<itemId>hash_(\w+)").unwrap(), Regex::new(r"<Item>hash_(\w+)</Item>").unwrap());
        for b in t.split("<Item type=\"CVehicleModData\">").skip(1) {
            let (Some(i), Some(a)) = (item.captures(b), b.find("<features>")) else { continue };
            let z = b[a..].find("</features>").map_or(a, |z| a + z);
            let at = b.find("<modShopAvailability>0x").and_then(|a| b[a + 23..].split('<').next()).and_then(|x| u64::from_str_radix(x, 16).ok()).unwrap_or(0);
            p.mods.push((hex(&i[1]), at, feat.captures_iter(&b[a..z]).map(|c| hex(&c[1])).collect()));
        }
    }
    Some(p)
}

/// item id -> text keys, best first
fn parse_labels(t: &str) -> HashMap<u32, Vec<u32>> {
    let key = Regex::new(r"^hash_(\w+)</Key>\s*<Value>\s*<hash_E9806307>hash_\w+</hash_E9806307>\s*<hash_C9B8217D>").unwrap();
    let lab = Regex::new(r"<hash_3165B05D>hash_(\w+)</hash_3165B05D>\s*<hash_33429E55>\s*<Item>hash_(\w+)").unwrap();
    t.split("<Key>").skip(1).filter_map(|b| {
        let c = key.captures(b)?;
        let mut v: Vec<(bool, u32)> = lab.captures_iter(b).map(|m| (&m[1] != "73186832", hex(&m[2]))).collect();
        v.sort_by_key(|x| x.0);
        Some((hex(&c[1]), v.into_iter().map(|x| x.1).collect()))
    }).collect()
}

/// Items the game gives out, and whether that is without any condition.
fn parse_awards(t: &str) -> HashMap<u32, bool> {
    let mut m = HashMap::new();
    for b in t.split("\n      <Key>").skip(1) {
        let free = b.starts_with("hash_E3A29974<");
        for x in b.split("\n            <Item>\n").skip(1) {
            if let Some(i) = x.trim_start().strip_prefix("<hash_E9806307>hash_") { *m.entry(hex(&i[..i.find('<').unwrap_or(0)])).or_insert(false) |= free; }
        }
    }
    m
}

fn walk(d: &Path, out: &mut Vec<PathBuf>) {
    for p in std::fs::read_dir(d).into_iter().flatten().flatten().map(|x| x.path()) { if p.is_dir() { walk(&p, out) } else { out.push(p) } }
}

pub fn build(tool: &Tool, has: impl Fn(u64) -> bool + Sync, tmp: &Path, step: impl Fn(usize) + Sync) -> Res<Catalog> {
    std::fs::create_dir_all(tmp).map_err(e("temporary folder"))?;
    step(1);
    let lang = "data.rpf/data/lang";
    let jobs = [format!("{lang}/american_final/global"), format!("{lang}/french_final/global"),
        format!("{lang}/american_final/idb_vehiclemod"), format!("{lang}/french_final/idb_vehiclemod"),
        "pack/story000/story000.rpf/data/itemdatabase/catalog_sp".into(), "packs.rpf/packs/base/data/vehicles/vehicle_metadata".into(),
        "pack/story000/story000.rpf/data/itemdatabase/catalog_awards_sp".into()];
    let dirs = jobs.par_iter().enumerate().map(|(i, j)| tool.export(j, &tmp.join(i.to_string()))).collect::<Res<Vec<_>>>()?;
    step(2);
    let text = |path: &Path| -> Res<HashMap<u32, String>> {
        let m: HashMap<String, serde_json::Value> = serde_json::from_slice(&std::fs::read(path).map_err(e("texts"))?).map_err(e("texts"))?;
        Ok(m.into_iter().filter_map(|(k, v)| Some((hex(k.strip_prefix("0x")?), v.as_str()?.replace('\u{a0}', " ").trim().to_string()))).collect())
    };
    let (gen, gfr, men, mfr) = (text(&dirs[0])?, text(&dirs[1])?, text(&dirs[2])?, text(&dirs[3])?);
    // Some builds omit one or both Chinese tables. Keep their fallbacks independent.
    let chinese = |table: &str| {
        tool.export(&format!("{lang}/chinesesimp_final/{table}"), &tmp.join(table))
            .and_then(|file| text(&file)).unwrap_or_default()
    };
    let (gzh, mzh) = (chinese("global"), chinese("idb_vehiclemod"));
    let mut files = Vec::new();
    walk(&dirs[4], &mut files);
    let labels = files.iter().filter_map(|f| std::fs::read_to_string(f).ok()).map(|t| parse_labels(&t)).max_by_key(|m| m.len()).unwrap_or_default();
    let mut files = Vec::new();
    walk(&dirs[6], &mut files);
    let awards = files.iter().filter_map(|f| std::fs::read_to_string(f).ok()).map(|t| parse_awards(&t)).max_by_key(|m| m.len()).unwrap_or_default();
    let mut files = Vec::new();
    walk(&dirs[5], &mut files);
    files.sort();
    let parts: Vec<Part> = files.par_iter().filter_map(|f| parse_metadata(&std::fs::read_to_string(f).ok()?, &has)).collect();
    step(3);
    // vehicle names and where their models are
    let list = tool.run(&["rpf9", "list", &tool.game.join("levels.rpf").to_string_lossy()])?;
    let archives: Vec<String> = list.lines().filter_map(|l| {
        let w: Vec<&str> = l.split_whitespace().collect();
        (w.len() >= 5 && w[3] == "archive" && w[4].contains("/vehicles/") && !w[4].ends_with("metadata")).then(|| w[4].to_string())
    }).collect();
    let rows: Vec<(String, u64, String)> = archives.par_iter().flat_map_iter(|a| {
        let t = tool.run(&["rpf9", "list", &tool.game.join("levels.rpf").to_string_lossy(), a]).unwrap_or_default();
        t.lines().filter_map(|l| {
            let w: Vec<&str> = l.split_whitespace().collect();
            if w.len() < 5 || w[3] != "fragment" { return None; }
            Some((a.clone(), u64::from_str_radix(w[1].strip_prefix("0x")?, 16).ok()?, w[4].to_string()))
        }).collect::<Vec<_>>()
    }).collect();
    let by_hash: HashMap<u64, &str> = rows.iter().map(|r| (r.1, r.0.as_str())).collect();
    // many vehicles are only known through a longer name (comet7_interior_bounds): try every shortened word
    let words = std::fs::read_to_string(tool.exe.with_file_name("gta6_names").join("vocabulary.txt")).unwrap_or_default();
    // and the names shown in the game, written as one word
    let shown: String = gen.values().filter(|s| s.len() < 32).map(|s| s.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase() + "\n").collect();
    let words = words + "\n" + &shown;
    let ids: HashMap<u64, String> = words.par_lines().flat_map_iter(|w| {
        let w = w.trim();
        let more = if w.len() < 24 && w.bytes().all(|b| b.is_ascii_alphanumeric()) { 11 } else { 1 };
        let cuts = w.match_indices('_').map(move |(i, _)| &w[..i]);
        cuts.chain([w]).filter(|s| !s.is_empty() && s.len() < 40 && !s.ends_with("_mid") && !s.ends_with("_hi"))
            .flat_map(|s| (1..=more).map(move |n| if n == 1 { s.to_string() } else { format!("{s}{n}") }))
            .filter_map(|s| { let h = name64(&s); by_hash.contains_key(&h).then_some((h, s)) }).collect::<Vec<_>>()
    }).collect();
    step(4);
    let mut feature: HashMap<u32, BTreeSet<u32>> = HashMap::new();
    let mut items: HashMap<u32, BTreeSet<u32>> = HashMap::new();
    let mut shops: HashMap<u32, u64> = HashMap::new();
    let table: HashMap<u32, u32> = parts.iter().flat_map(|p| p.colors.iter().copied()).collect();
    for p in &parts {
        for (l, f) in &p.features { feature.entry(*l).or_default().insert(*f); }
        for (i, at, fs) in &p.mods { *shops.entry(*i).or_default() |= at; for f in fs { items.entry(*f).or_default().insert(*i); } }
    }
    let names_of = |l: u32| -> Vec<Name> {
        feature.get(&l).into_iter().flatten().flat_map(|f| items.get(f).into_iter().flatten()).filter_map(|i| {
            let k = labels.get(i)?.iter().find(|k| men.contains_key(k))?;
            let name = Name::localized(men[k].clone(), mfr.get(k), mzh.get(k));
            Some((name.en.clone(), name))
        }).collect::<BTreeMap<_, _>>().into_values().collect()
    };
    let offer_of = |l: u32| -> Offer {
        let mut o = Offer::default();
        for i in feature.get(&l).into_iter().flatten().flat_map(|f| items.get(f).into_iter().flatten()) {
            let at = shops.get(i).copied().unwrap_or(0);
            if let (true, Some(free)) = (at != 0, awards.get(i)) { o.add(&Offer { state: 1 + *free as u8, shops: (0..64).filter(|b| at >> b & 1 == 1).collect() }); }
        }
        o
    };
    let mut cars: BTreeMap<String, Vec<Livery>> = BTreeMap::new();
    for p in parts.iter().filter(|p| !p.liveries.is_empty()) {
        let mut set: Vec<Livery> = Vec::new();
        for (d, m, l, slots) in &p.liveries {
            let (d, m, l) = (*d, *m, *l);
            let (d, m) = (if has(d) { d } else { 0 }, if has(m) { m } else { 0 });
            if d == 0 && m == 0 { continue; }
            let (d, m) = (if d == 0 { String::new() } else { format!("{d:016X}") }, if m == 0 { String::new() } else { format!("{m:016X}") });
            let at = set.iter().position(|x| x.diffuse == d && x.mask == m).unwrap_or_else(|| {
                set.push(Livery { diffuse: d, mask: m, names: vec![], entries: 0, offer: Offer::default(), looks: vec![] }); set.len() - 1 });
            set[at].entries += 1;
            let offer = offer_of(l);
            set[at].offer.add(&offer);
            if let Some(s) = slots {
                let (names, colors) = (names_of(l), colors(s, &table));
                let same = |x: &Look| x.colors == colors && (names.is_empty() || x.names.iter().any(|n| n.en == names[0].en));
                match set[at].looks.iter_mut().find(|x| same(x)) { Some(x) => x.offer.add(&offer), None => set[at].looks.push(Look { names, offer, colors }) }
            }
            for name in names_of(l) {
                if !set[at].names.iter().any(|n| n.en == name.en) { set[at].names.push(name); }
            }
        }
        if set.is_empty() { continue; }
        for s in &mut set { s.looks.sort_by_key(|l| (l.names.is_empty(), l.names.first().map(|n| n.en.clone()))); s.names.sort_by(|a, b| a.en.cmp(&b.en)); }
        let mut who: Vec<String> = p.ids.iter().filter_map(|i| ids.get(i).cloned()).collect();
        who.sort();
        // a model whose name nobody knows yet still groups its liveries
        if who.is_empty() { who = p.ids.iter().filter(|i| by_hash.contains_key(i)).map(|i| format!("hash_{i:016x}")).collect(); who.sort(); }
        if who.is_empty() { who.push(String::new()); }
        for w in who {
            let v = cars.entry(w).or_default();
            for s in &set { if !v.iter().any(|x| x.diffuse == s.diffuse && x.mask == s.mask) { v.push(s.clone()); } }
        }
    }
    let mut vehicles: Vec<Vehicle> = cars.into_iter().map(|(id, mut liveries)| {
        liveries.sort_by_key(|l| (l.diffuse.is_empty(), l.names.is_empty(), l.names.first().map(|n| n.en.clone())));
        let k = joaat(&id);
        let en = gen.get(&k).filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| id.clone());
        let archive = by_hash.get(&name64(&format!("{id}_mid"))).or_else(|| by_hash.get(&name64(&id))).or_else(|| by_hash.get(&u64::from_str_radix(id.strip_prefix("hash_")?, 16).ok()?)).map(|s| s.to_string());
        Vehicle { name: Name::localized(en, gfr.get(&k), gzh.get(&k)), archive, id, liveries }
    }).collect();
    vehicles.sort_by_key(|v| (v.id.is_empty(), v.name.en.trim_start_matches(|c: char| !c.is_alphanumeric()).to_lowercase(), v.id.clone()));
    if vehicles.is_empty() { return Err("no livery was found: this game version may not be supported".into()); }
    Ok(Catalog { version: VERSION, signature: signature(&tool.game), vehicles })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hashes() {
        assert_eq!(joaat("elegy"), 0x0BBA2261);
        assert_eq!(name64("elegy"), 0xD3A1_9CEC_E719_C563);
        assert_eq!(name64("elegy_mid"), 0x1B75_ED8B_6522_F3EB);
        assert_eq!(name64("levels/americas/vehicles/vehicles_cars_sport/elegy"), 0xD8A4_05AA_B30C_453C);
    }
}

#[cfg(test)]
mod game_tests {
    use super::*;
    /// Needs GAME and TOOL. Builds the whole catalogue, then converts every vehicle model it names.
    #[test]
    fn whole_game() {
        let (game, exe): (PathBuf, PathBuf) = (std::env::var("GAME").unwrap().into(), std::env::var("TOOL").unwrap().into());
        let lib = crate::tex::Library::open(&game).unwrap();
        let tmp = std::env::temp_dir().join("ls_catalog_test");
        let t = std::time::Instant::now();
        let tool = Tool { exe: exe.clone(), game: game.clone(), names: None };
        let c = build(&tool, |k| lib.has(k), &tmp, |_| {}).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        let l: Vec<&Livery> = c.vehicles.iter().flat_map(|v| &v.liveries).collect();
        println!("{:?}: {} vehicles ({} with a model), {} images ({} colour, {} named)", t.elapsed(), c.vehicles.len(),
            c.vehicles.iter().filter(|v| v.archive.is_some()).count(), l.len(), l.iter().filter(|x| !x.diffuse.is_empty()).count(), l.iter().filter(|x| !x.names.is_empty()).count());
        let el = c.vehicles.iter().find(|v| v.id == "elegy").unwrap();
        let csi = el.liveries.iter().find(|x| x.diffuse == "1E943E9494843FD3").unwrap();
        println!("{} / {:?}", el.name.en, csi.names.iter().map(|n| &n.fr).collect::<Vec<_>>());
        assert_eq!(csi.names.len(), 2);
        // Elegy: two anime entries on sale, one design to unlock, some never offered
        assert_eq!(csi.offer.state, 2);
        let looks: Vec<&Look> = el.liveries.iter().flat_map(|l| &l.looks).collect();
        for k in &looks { println!("  {} {:?} {:?} {}", k.offer.state, k.offer.shops, k.names.iter().map(|n| &n.fr).collect::<Vec<_>>(), k.colors); }
        assert_eq!(looks.iter().filter(|k| k.offer.state == 1).map(|k| k.names[0].fr.contains("Venturas")).collect::<Vec<_>>(), [true]);
        assert!(looks.iter().any(|k| k.offer.state == 0));
        let n = |s: u8| l.iter().filter(|x| x.offer.state == s).count();
        println!("offered {}, to unlock {}, never offered {}; looks {}, unknown colours {}", n(2), n(1), n(0), l.iter().map(|x| x.looks.len()).sum::<usize>(),
            l.iter().flat_map(|x| &x.looks).filter(|k| k.colors.contains("808080")).count());
        std::fs::write(std::env::temp_dir().join("ls_catalog.json"), serde_json::to_vec(&c).unwrap()).unwrap();
        let names = std::env::temp_dir().join("ls_names"); std::fs::create_dir_all(&names).unwrap();
        let with: Vec<&Vehicle> = c.vehicles.iter().filter(|v| v.archive.is_some()).collect();
        std::fs::write(names.join("vocabulary.txt"), with.iter().map(|v| format!("{0}\n{0}_mid\n{1}\n", v.id, v.archive.as_ref().unwrap())).collect::<String>()).unwrap();
        let tool = Tool { exe, game, names: Some(names) };
        let t = std::time::Instant::now();
        let r: Vec<(String, Res<usize>)> = with.par_iter().map(|v| { let d = std::env::temp_dir().join(format!("ls_m_{}", v.id)); let a = v.archive.as_ref().unwrap();
            (v.id.clone(), crate::mesh::export(&tool, a, &format!("{}_mid", v.id), &d).or_else(|_| crate::mesh::export(&tool, a, &v.id, &d)).map(|b| {
                let n = u32::from_le_bytes(b[..4].try_into().unwrap()) as usize; let j: serde_json::Value = serde_json::from_slice(&b[4..4 + n]).unwrap();
                j["groups"][0]["idx"][1].as_u64().unwrap() as usize / 3 })) }).collect();
        let bad: Vec<_> = r.iter().filter(|x| !matches!(x.1, Ok(n) if n > 100)).collect();
        println!("{:?}: {} models ok, problems {:?}", t.elapsed(), r.len() - bad.len(), bad);
    }
}
