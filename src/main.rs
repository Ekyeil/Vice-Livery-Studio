#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod catalog;
mod mesh;
mod tex;

use catalog::{Catalog, Tool};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::{http, ipc::Response, AppHandle, Emitter, Manager, State};
use tex::{anyhow_lite::*, scan_installed, Installed, Library, Rgba};

const OWN: &str = "livery_studio";

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Settings { game: String, vodka: String, out: String, lang: String }

struct Pending { path: PathBuf, stamp: Option<SystemTime>, image: Rgba, d: String, m: String }

#[derive(Default)]
struct Inner {
    settings: Settings,
    lib: Option<Arc<Library>>,
    catalog: Option<Arc<Catalog>>,
    installed: Vec<Installed>,
    pending: Option<Arc<Pending>>,
    last_out: Option<PathBuf>,
}
struct App { data: PathBuf, tool: PathBuf, s: Mutex<Inner>, job: Mutex<()> }

impl App {
    fn mods(&self) -> Res<PathBuf> {
        let v = self.s.lock().unwrap().settings.vodka.clone();
        if v.is_empty() { return Err("VODKA folder is not set".into()); }
        let own = launcher().and_then(|c| c["modsDir"].as_str().map(str::to_string)).filter(|s| !s.trim().is_empty());
        Ok(own.map(PathBuf::from).unwrap_or_else(|| Path::new(&v).join("mods")).join("textures"))
    }
    fn rescan(&self) {
        let v = self.mods().map(|m| scan_installed(&m)).unwrap_or_default();
        self.s.lock().unwrap().installed = v;
    }
    fn lib(&self) -> Res<Arc<Library>> { self.s.lock().unwrap().lib.clone().ok_or_else(|| "The game folder is not set".into()) }
    fn save(&self) -> Res<()> {
        let s = self.s.lock().unwrap().settings.clone();
        std::fs::create_dir_all(&self.data).map_err(e("settings"))?;
        std::fs::write(self.data.join("settings.json"), serde_json::to_vec_pretty(&s).unwrap()).map_err(e("settings"))
    }
    /// A temporary folder the tool accepts: it refuses to write anywhere under the folder that holds the game.
    fn work(&self, name: &str) -> Res<PathBuf> {
        let game = PathBuf::from(&self.s.lock().unwrap().settings.game);
        work_folder(&game, &[std::env::temp_dir(), self.data.clone()]).map(|p| p.join(format!("livery-studio-{}-{name}", std::process::id())))
    }
    fn tool(&self, names: Option<PathBuf>) -> Tool {
        Tool { exe: self.tool.clone(), game: self.s.lock().unwrap().settings.game.clone().into(), names }
    }
    fn active(&self, key: u64) -> Option<PathBuf> { self.s.lock().unwrap().installed.iter().find(|i| i.key == key).map(|i| i.path.clone()) }

    fn layer(&self, key: &str, level: usize, stock: bool) -> Res<Option<Rgba>> {
        let Ok(k) = u64::from_str_radix(key, 16) else { return Ok(None) };
        if !stock { if let Some(p) = self.active(k) { return Library::from_dgtex(&p, level).map(Some); } }
        self.lib()?.stock(k, level).map(Some)
    }
    /// What the player sees: the colour image, with the mask as transparency (transparent = car paint).
    fn art(&self, d: &str, m: &str, level: usize, stock: bool) -> Res<Rgba> {
        // zone numbers cannot be averaged: colour a design at full size, then shrink it
        if u64::from_str_radix(d, 16).is_err() && level > 0 {
            let mut im = self.art(d, m, 0, stock)?;
            for _ in 0..level { im = tex::halve(&im, true); }
            return Ok(im);
        }
        let mask = self.layer(m, level, stock)?;
        let Some(mut im) = self.layer(d, level, stock)? else {
            return Ok(design(mask.ok_or("this livery has no image")?));
        };
        for (i, p) in im.px.chunks_exact_mut(4).enumerate() {
            p[3] = mask.as_ref().and_then(|k| k.px.get(i * 4)).map_or(255, |r| (r.saturating_sub(128) as u32 * 2 + 1).min(255) as u8);
            if mask.is_some() && p[3] == 1 { p[3] = 0; }
        }
        Ok(im)
    }
}

/// A recolourable design as a picture. Blue holds a zone number (steps of 16, zone 0 = car paint) and red/green
/// hold shapes; the game picks the colours, so each zone simply gets its own here.
fn design(mut k: Rgba) -> Rgba {
    const ZONES: [[u8; 3]; 16] = [[236, 233, 224], [240, 128, 92], [94, 178, 214], [244, 200, 92], [142, 116, 206], [120, 196, 130], [214, 92, 128], [74, 118, 190],
        [226, 160, 200], [150, 210, 200], [176, 132, 92], [200, 214, 110], [100, 100, 116], [170, 176, 230], [208, 84, 60], [60, 140, 130]];
    for p in k.px.chunks_exact_mut(4) {
        let zone = (p[2] / 16) as usize;
        let shape = p[0].max(p[1]);
        let a = if zone > 0 { 255 } else if shape < 140 { 0 } else { ((shape - 128) as u32 * 2 + 1).min(255) as u8 };
        let c = ZONES[zone];
        p.copy_from_slice(&[c[0], c[1], c[2], a]);
    }
    k
}

fn png(im: &Rgba) -> Res<Vec<u8>> {
    use image::{codecs::png::*, ExtendedColorType, ImageEncoder};
    let mut v = Vec::new();
    PngEncoder::new_with_quality(&mut v, CompressionType::Fast, FilterType::Sub)
        .write_image(&im.px, im.w as u32, im.h as u32, ExtendedColorType::Rgba8).map_err(e("png"))?;
    Ok(v)
}

fn work_folder(game: &Path, choices: &[PathBuf]) -> Res<PathBuf> {
    let real = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf()).to_string_lossy().trim_start_matches(r"\\?\").to_lowercase();
    let game = real(game);
    let Some(kept) = Path::new(&game).parent() else { return Err("err_place".into()) };
    choices.iter().find(|c| !Path::new(&real(c)).starts_with(kept)).cloned().ok_or_else(|| "err_place".to_string())
}
fn launcher() -> Option<Value> {
    let p = Path::new(&std::env::var("APPDATA").ok()?).join("app.skuza.vodka/launcher-config.json");
    paths_of(&std::fs::read(p).ok()?)
}
/// The folders written by the VODKA launcher.
fn paths_of(config: &[u8]) -> Option<Value> {
    let c: Value = serde_json::from_slice(config).ok()?;
    Some(c.get("paths").cloned().unwrap_or(c))
}
fn is_game(p: &Path) -> bool { p.join("game_scarlett_master.exe").is_file() && p.join("data/ttdb/vehicles").is_dir() }
fn is_vodka(p: &Path) -> bool { p.join("plugins/vise-textures.asi").is_file() }
/// Stricter, for guesses: an unpacked mod bundle also has the plugin.
fn has_vodka(p: &Path) -> bool { p.join("vodka.exe").is_file() && is_vodka(p) }

/// Looks where the launcher says, then near those folders, then through the drives (a few seconds at most).
fn detect() -> (Option<PathBuf>, Option<PathBuf>) {
    let mut game = launcher().and_then(|c| c["gameDir"].as_str().map(PathBuf::from)).filter(|p| is_game(p));
    let mut vodka = launcher().and_then(|c| Some(PathBuf::from(c["larpExe"].as_str()?).parent()?.to_path_buf())).filter(|p| has_vodka(p));
    for root in [winreg::enums::HKEY_CURRENT_USER, winreg::enums::HKEY_LOCAL_MACHINE] {
        let Ok(k) = winreg::RegKey::predef(root).open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall") else { continue };
        for n in k.enum_keys().flatten() {
            let Ok(s) = k.open_subkey(&n) else { continue };
            for v in ["InstallLocation", "UninstallString"] {
                let Ok(p) = s.get_value::<String, _>(v) else { continue };
                let p = PathBuf::from(p.trim_matches('"'));
                for c in [Some(p.as_path()), p.parent()].into_iter().flatten() { if vodka.is_none() && has_vodka(c) { vodka = Some(c.to_path_buf()); } }
            }
        }
    }
    let end = Instant::now() + Duration::from_secs(6);
    let mut queue: std::collections::VecDeque<(PathBuf, u8)> = Default::default();
    if let Some(p) = game.as_ref().and_then(|g| g.parent()) { queue.push_back((p.to_path_buf(), 2)); }
    for d in b'C'..=b'Z' { let p = PathBuf::from(format!("{}:\\", d as char)); if p.is_dir() { queue.push_back((p, 5)); } }
    while let Some((d, depth)) = queue.pop_front() {
        if (game.is_some() && vodka.is_some()) || Instant::now() > end { break; }
        if game.is_none() && is_game(&d) { game = Some(d.clone()); }
        if vodka.is_none() && has_vodka(&d) { vodka = Some(d.clone()); }
        if depth == 0 { continue; }
        for f in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let n = f.file_name().to_string_lossy().to_lowercase();
            let skip = n.starts_with(['$', '.']) || ["windows", "node_modules", "appdata", "programdata", "system volume information"].contains(&n.as_str());
            if !skip && f.file_type().is_ok_and(|t| t.is_dir()) { queue.push_back((f.path(), depth - 1)); }
        }
    }
    (game, vodka)
}

fn state_json(app: &App) -> Value {
    let s = app.s.lock().unwrap();
    let own = |p: &Path| p.parent().and_then(|d| d.file_name()).is_some_and(|n| n == OWN);
    json!({ "settings": s.settings, "gameOk": s.lib.is_some(), "vodkaOk": is_vodka(Path::new(&s.settings.vodka)),
        "tool": app.tool.is_file(),
        "installed": s.installed.iter().map(|i| json!({ "key": format!("{:016X}", i.key), "own": own(&i.path), "path": i.path })).collect::<Vec<_>>() })
}

#[tauri::command(async)]
fn start(app: State<App>) -> Res<Value> {
    let (g, v) = { let s = app.s.lock().unwrap(); (s.settings.game.clone(), s.settings.vodka.clone()) };
    if !is_game(Path::new(&g)) || !is_vodka(Path::new(&v)) {
        let (dg, dv) = detect();
        let mut s = app.s.lock().unwrap();
        if !is_game(Path::new(&g)) { s.settings.game = dg.map(|p| p.display().to_string()).unwrap_or_default(); }
        if !is_vodka(Path::new(&v)) { s.settings.vodka = dv.map(|p| p.display().to_string()).unwrap_or_default(); }
    }
    open_game(&app)?;
    let _ = app.save();
    app.rescan();
    Ok(state_json(&app))
}
fn open_game(app: &App) -> Res<()> {
    let g = app.s.lock().unwrap().settings.game.clone();
    let lib = if g.is_empty() { None } else { Some(Arc::new(Library::open(Path::new(&g))?)) };
    app.s.lock().unwrap().lib = lib;
    Ok(())
}

#[tauri::command(async)]
fn set_setting(app: State<App>, key: String, value: String) -> Res<Value> {
    match key.as_str() {
        "game" if !is_game(Path::new(&value)) => return Err("err_game".into()),
        "vodka" if !is_vodka(Path::new(&value)) => return Err("err_vodka".into()),
        _ => {}
    }
    {
        let mut s = app.s.lock().unwrap();
        match key.as_str() { "game" => s.settings.game = value, "vodka" => s.settings.vodka = value, "out" => s.settings.out = value, _ => s.settings.lang = value }
    }
    if key == "game" { open_game(&app)?; app.s.lock().unwrap().catalog = None; }
    app.save()?;
    app.rescan();
    Ok(state_json(&app))
}

#[tauri::command(async)]
fn get_catalog(h: AppHandle, app: State<App>, force: bool) -> Res<Value> {
    let _one = app.job.lock().unwrap();
    let lib = app.lib()?;
    let file = app.data.join("catalog.json");
    let sig = catalog::signature(Path::new(&app.s.lock().unwrap().settings.game));
    let cached = (!force).then(|| std::fs::read(&file).ok()).flatten().and_then(|b| serde_json::from_slice::<Catalog>(&b).ok())
        .filter(|c| c.version == catalog::VERSION && c.signature == sig);
    let c = match cached {
        Some(c) => c,
        None => {
            if !app.tool.is_file() || !app.tool.with_file_name("gta6_names").is_dir() { return Err("err_tool".into()); }
            let tmp = app.work("catalog")?;
            let _ = std::fs::remove_dir_all(&tmp);
            let r = catalog::build(&app.tool(None), |k| lib.has(k), &tmp, |n| { let _ = h.emit("progress", n); });
            let _ = std::fs::remove_dir_all(&tmp);
            let _ = std::fs::remove_dir_all(app.data.join("models"));
            let c = r?;
            std::fs::write(&file, serde_json::to_vec(&c).unwrap()).map_err(e("catalogue"))?;
            c
        }
    };
    let c = Arc::new(c);
    app.s.lock().unwrap().catalog = Some(c.clone());
    serde_json::to_value(&*c).map_err(e("catalogue"))
}

#[tauri::command(async)]
fn model(app: State<App>, id: String) -> Res<Response> {
    let v = app.s.lock().unwrap().catalog.as_ref().and_then(|c| c.vehicles.iter().find(|v| v.id == id).cloned()).ok_or("unknown vehicle")?;
    let archive = v.archive.ok_or("err_model")?;
    let dir = app.data.join("models");
    let file = dir.join(format!("{id}.bin"));
    if let Ok(b) = std::fs::read(&file) { return Ok(Response::new(b)); }
    let _one = app.job.lock().unwrap();
    std::fs::create_dir_all(&dir).map_err(e("models"))?;
    let names = dir.join("names");
    std::fs::create_dir_all(&names).map_err(e("models"))?;
    // the archives only store hashes for these; the tool needs the words to find them again
    std::fs::write(names.join("vocabulary.txt"), format!("{id}\n{id}_mid\n{archive}\n")).map_err(e("models"))?;
    let tool = app.tool(Some(names));
    let tmp = app.work("model")?;
    let b = mesh::export(&tool, &archive, &format!("{id}_mid"), &tmp).or_else(|_| mesh::export(&tool, &archive, &id, &tmp)).map_err(|_| "err_model".to_string())?;
    let _ = std::fs::write(&file, &b);
    Ok(Response::new(b))
}

fn load(app: &App, path: &Path, d: &str, m: &str) -> Res<Value> {
    let key = u64::from_str_radix(if d.is_empty() { m } else { d }, 16).map_err(e("livery"))?;
    let want = app.lib()?.desc(key)?;
    let stamp = std::fs::metadata(path).and_then(|x| x.modified()).ok();
    let im = image::ImageReader::open(path).map_err(e("image"))?.with_guessed_format().map_err(e("image"))?.decode().map_err(|_| "err_image".to_string())?.to_rgba8();
    let (w, h) = im.dimensions();
    let clear = im.pixels().filter(|p| p[3] < 250).count();
    let im = if (w as usize, h as usize) == (want.w, want.h) { im } else {
        image::imageops::resize(&im, want.w as u32, want.h as u32, if d.is_empty() { image::imageops::FilterType::Nearest } else { image::imageops::FilterType::Lanczos3 }) };
    app.s.lock().unwrap().pending = Some(Arc::new(Pending { path: path.into(), stamp, image: Rgba { w: want.w, h: want.h, px: im.into_raw() }, d: d.into(), m: m.into() }));
    Ok(json!({ "w": w, "h": h, "needW": want.w, "needH": want.h, "clear": clear as f64 / (w as f64 * h as f64),
        "file": path.file_name().map(|n| n.to_string_lossy().into_owned()) }))
}
#[tauri::command(async)]
fn load_image(app: State<App>, path: String, d: String, m: String) -> Res<Value> { load(&app, Path::new(&path), &d, &m) }

/// Reloads the chosen image when an editor has saved it again.
#[tauri::command(async)]
fn refresh_pending(app: State<App>) -> Res<Option<Value>> {
    let Some(p) = app.s.lock().unwrap().pending.clone() else { return Ok(None) };
    let now = std::fs::metadata(&p.path).and_then(|x| x.modified()).ok();
    if now.is_none() || now == p.stamp || now.is_some_and(|t| t.elapsed().is_ok_and(|x| x < Duration::from_millis(400))) { return Ok(None); }
    load(&app, &p.path, &p.d, &p.m).map(Some)
}
#[tauri::command]
fn cancel_pending(app: State<App>) { app.s.lock().unwrap().pending = None; }

/// Sets a replacement aside instead of deleting it.
fn set_aside(p: &Path) -> Res<()> {
    let mut to = p.with_extension("dgtex.off");
    let mut n = 1;
    while to.exists() { n += 1; to = p.with_extension(format!("dgtex.off{n}")); }
    std::fs::rename(p, to).map_err(e("err_locked"))
}

#[tauri::command(async)]
fn install(app: State<App>) -> Res<Value> {
    let _one = app.job.lock().unwrap();
    let p = app.s.lock().unwrap().pending.clone().ok_or("no image chosen")?;
    let lib = app.lib()?;
    let dir = app.mods()?.join(OWN);
    let mut files: Vec<(u64, Vec<u8>)> = vec![];
    if p.d.is_empty() {
        let k = u64::from_str_radix(&p.m, 16).map_err(e("livery"))?;
        files.push((k, lib.build(k, &p.image)?));
    } else {
        let k = u64::from_str_radix(&p.d, 16).map_err(e("livery"))?;
        let mut im = p.image.clone();
        im.px.chunks_exact_mut(4).for_each(|q| q[3] = 255);
        files.push((k, lib.build(k, &im)?));
        if let Ok(mk) = u64::from_str_radix(&p.m, 16) {
            let mut mask = lib.stock(mk, 0)?;
            // red: 255 shows the livery, 128 shows the car's paint
            if (mask.w, mask.h) == (p.image.w, p.image.h) {
                mask.px.chunks_exact_mut(4).zip(p.image.px.chunks_exact(4)).for_each(|(q, s)| q[0] = 128 + s[3] / 2);
            } else { mask.px.chunks_exact_mut(4).for_each(|q| q[0] = 255); }
            files.push((mk, lib.build(mk, &mask)?));
        }
    }
    std::fs::create_dir_all(&dir).map_err(e("mods folder"))?;
    let tmp = |k: u64| dir.join(format!("{k:016X}.tmp"));
    for (k, b) in &files { std::fs::write(tmp(*k), b).map_err(e("mods folder"))?; }
    app.rescan();
    for (k, _) in &files {
        let to = dir.join(format!("{k:016X}.dgtex"));
        let others: Vec<PathBuf> = app.s.lock().unwrap().installed.iter().filter(|i| i.key == *k && i.path != to).map(|i| i.path.clone()).collect();
        for o in others { set_aside(&o)?; }
        std::fs::rename(tmp(*k), &to).map_err(e("err_locked"))?;
    }
    app.s.lock().unwrap().pending = None;
    app.rescan();
    Ok(state_json(&app))
}

#[tauri::command(async)]
fn restore(app: State<App>, d: String, m: String) -> Res<Value> {
    let _one = app.job.lock().unwrap();
    app.rescan();
    let (inst, cat) = { let s = app.s.lock().unwrap(); (s.installed.clone(), s.catalog.clone()) };
    // a finish mask can serve two images: keep it while the other one is still replaced
    let busy = !d.is_empty() && cat.is_some_and(|c| c.vehicles.iter().flat_map(|v| &v.liveries)
        .any(|l| l.mask == m && l.diffuse != d && inst.iter().any(|i| format!("{:016X}", i.key) == l.diffuse)));
    for i in &inst {
        let k = format!("{:016X}", i.key);
        if k == d || (k == m && !busy) { set_aside(&i.path)?; }
    }
    app.rescan();
    Ok(state_json(&app))
}

fn clean(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_control() || "<>:\"/\\|?*'".contains(c) { ' ' } else { c }).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() { "livery".into() } else { t.trim_end_matches('.').into() }
}

#[tauri::command(async)]
fn extract(app: State<App>, d: String, m: String, car: String, name: String, stock: bool) -> Res<String> {
    let out = app.s.lock().unwrap().settings.out.clone();
    let dir = Path::new(&out).join(clean(&car));
    std::fs::create_dir_all(&dir).map_err(e("export folder"))?;
    let im = if d.is_empty() { app.layer(&m, 0, stock)?.ok_or("this livery has no image")? } else { app.art(&d, &m, 0, stock)? };
    // never overwrite an image the player may have painted on
    let mut to = dir.join(format!("{}.png", clean(&name)));
    let mut n = 1;
    while to.exists() { n += 1; to = dir.join(format!("{} ({n}).png", clean(&name))); }
    std::fs::write(&to, png(&im)?).map_err(e("export"))?;
    app.s.lock().unwrap().last_out = Some(to.clone());
    Ok(to.display().to_string())
}
/// The outline layer drawn by the interface, saved beside the last extracted image.
#[tauri::command(async)]
fn save_guide(app: State<App>, req: tauri::ipc::Request) -> Res<()> {
    let tauri::ipc::InvokeBody::Raw(b) = req.body() else { return Err("no image".into()) };
    if !b.starts_with(b"\x89PNG") { return Err("no image".into()); }
    let p = app.s.lock().unwrap().last_out.clone().ok_or("nothing extracted")?;
    std::fs::write(p.with_file_name("_guide.png"), b).map_err(e("export"))
}
#[tauri::command]
fn reveal(path: String) {
    let p = Path::new(&path);
    let mut c = std::process::Command::new("explorer.exe");
    if p.is_file() { use std::os::windows::process::CommandExt; c.raw_arg(format!("/select,\"{path}\"")); } else if p.is_dir() { c.arg(p); } else { return; }
    let _ = c.spawn();
}
#[tauri::command(async)]
fn rescan(app: State<App>) -> Value { app.rescan(); state_json(&app) }

fn serve(app: &App, path: &str) -> Res<Vec<u8>> {
    let p: Vec<&str> = path.trim_matches('/').split('/').collect();
    let level = |i: usize| p.get(i).and_then(|x| x.parse().ok()).unwrap_or(0usize);
    match p.first().copied() {
        Some("art") if p.len() == 5 => png(&app.art(p[1], p[2], level(3), p[4] == "stock")?),
        Some("pending") => {
            let q = app.s.lock().unwrap().pending.clone().ok_or("nothing")?;
            let mut im = q.image.clone();
            if q.d.is_empty() { im = design(im); }
            else if q.m.is_empty() { im.px.chunks_exact_mut(4).for_each(|p| p[3] = 255); }
            png(&im)
        }
        _ => Err("not found".into()),
    }
}

fn main() {
    let exe = std::env::current_exe().unwrap_or_default();
    let here = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    // portable: everything stays beside the program, unless that folder is read-only
    let mut data = here.join("data");
    if std::fs::create_dir_all(&data).and_then(|_| std::fs::write(data.join(".w"), b"")).is_err() {
        data = PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join("LiveryStudio");
        let _ = std::fs::create_dir_all(&data);
    }
    let _ = std::fs::remove_file(data.join(".w"));
    let mut settings: Settings = std::fs::read(data.join("settings.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if settings.out.is_empty() { settings.out = here.join("Extracted").display().to_string(); }
    let app = App { tool: here.join("tools/openrage-cli.exe"), data: data.clone(), s: Mutex::new(Inner { settings, ..Default::default() }), job: Mutex::new(()) };
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", data.join("webview"));
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app)
        .register_asynchronous_uri_scheme_protocol("tex", |ctx, req, out| {
            let h = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let r = serve(&h.state::<App>(), req.uri().path());
                let b = http::Response::builder().header("Access-Control-Allow-Origin", "*").header("Cache-Control", "max-age=3600");
                out.respond(match r {
                    Ok(v) => b.header("Content-Type", "image/png").body(v).unwrap(),
                    Err(x) => http::Response::builder().status(404).header("Access-Control-Allow-Origin", "*").body(x.into_bytes()).unwrap(),
                });
            });
        })
        .invoke_handler(tauri::generate_handler![start, set_setting, get_catalog, model, load_image, refresh_pending, cancel_pending, install, restore, extract, save_guide, reveal, rescan])
        .run(tauri::generate_context!())
        .expect("could not start the window");
}

#[cfg(test)]
mod tests {
    #[test]
    fn launcher_folders() {
        let p = super::paths_of(br#"{"paths":{"gameDir":"D:\\G","larpExe":"D:\\V\\vodka.exe","modsDir":""},"launch":{}}"#).unwrap();
        assert_eq!((p["gameDir"].as_str(), p["larpExe"].as_str()), (Some("D:\\G"), Some("D:\\V\\vodka.exe")));
    }
    #[test]
    fn work_folder_is_outside_the_game_parent() {
        use std::path::{Path, PathBuf};
        let c = [PathBuf::from(r"D:\Games\GTA\GTA6MODS\app\data"), PathBuf::from(r"C:\none\Temp")];
        assert_eq!(super::work_folder(Path::new(r"D:\Games\GTA\GTA"), &c).unwrap(), c[1]);
        assert_eq!(super::work_folder(Path::new(r"C:\GTA"), &c).unwrap(), c[0]);
        assert!(super::work_folder(Path::new(r"C:\GTA"), &c[1..]).is_err());
    }
    /// Prints what is found on this computer.
    #[test]
    fn detects_here() { println!("{:?}", super::detect()); }
}
