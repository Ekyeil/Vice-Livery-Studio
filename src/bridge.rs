//! Local file protocol for the Node CLI. Windows GUI builds have no console.
use super::*;
use catalog::{Livery, Vehicle};
use std::{collections::HashMap, fs};

fn resource(car: &Vehicle, livery: &Livery) -> String {
    format!("{}:{}:{}", car.id, livery.diffuse, livery.mask)
}

pub(super) fn query(
    catalog: &Catalog,
    vehicle: Option<&str>,
    images_only: bool,
    workshop: Option<u8>,
    offered: bool,
) -> Value {
    let mut index = HashMap::<&str, Vec<Value>>::new();
    for car in &catalog.vehicles {
        for livery in &car.liveries {
            for key in [&livery.diffuse, &livery.mask] {
                if key.is_empty() { continue; }
                index.entry(key.as_str()).or_default().push(json!({
                    "resourceId": resource(car, livery), "vehicleId": car.id,
                    "diffuseKey": livery.diffuse, "maskKey": livery.mask,
                    "entries": livery.entries, "names": livery.names
                }));
            }
        }
    }
    let mut rows = Vec::new();
    for car in &catalog.vehicles {
        if vehicle.is_some_and(|id| id != car.id.as_str()) { continue; }
        for livery in &car.liveries {
            let image = !livery.diffuse.is_empty();
            if images_only && !image { continue; }
            if offered && livery.offer.state == 0 { continue; }
            if workshop.is_some_and(|shop| !livery.offer.shops.contains(&shop)) { continue; }
            let availability = match livery.offer.state {
                0 => "no_known_offer",
                1 => "unlock_required",
                2 => "offered_from_start",
                _ => "unknown",
            };
            let id = resource(car, livery);
            rows.push(json!({
                "vehicleId": car.id, "vehicleName": car.name, "resourceId": id,
                "liveryId": id, "names": livery.names, "looks": livery.looks,
                "diffuseKey": livery.diffuse, "maskKey": livery.mask,
                "kind": if image { "image" } else { "design" },
                "offer": livery.offer, "inferredAvailability": availability,
                "previewAvailable": car.archive.is_some(), "npcUsage": "unknown",
                "unlockStatus": "unknown_without_save_data", "unlockRequirements": null,
                "sharedTextureReferences": index.get(livery.diffuse.as_str()).cloned().unwrap_or_default(),
                "maskReferences": index.get(livery.mask.as_str()).cloned().unwrap_or_default()
            }));
        }
    }
    json!({ "schemaVersion": 1, "gameBuild": catalog.signature, "results": rows })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    action: String,
    resource_id: Option<String>,
    vehicle: Option<String>,
    workshop: Option<u8>,
    images_only: Option<bool>,
    offered: Option<bool>,
    game: Option<String>,
    vodka: Option<String>,
    look: Option<usize>,
}

fn execute(app: &App, dir: &Path) -> Res<Value> {
    let bytes = fs::read(dir.join("job.json")).map_err(e("request"))?;
    let job: Job = serde_json::from_slice(&bytes).map_err(e("request"))?;
    let mut settings = app.s.lock().unwrap().settings.clone();
    if let Some(game) = job.game { settings.game = game; }
    if let Some(vodka) = job.vodka { settings.vodka = vodka; }
    if settings.game.is_empty() || (job.action == "plan" && settings.vodka.is_empty()) {
        let (game, vodka) = detect();
        if settings.game.is_empty() { settings.game = game.unwrap_or_default().display().to_string(); }
        if settings.vodka.is_empty() { settings.vodka = vodka.unwrap_or_default().display().to_string(); }
    }
    if !is_game(Path::new(&settings.game)) { return Err("err_game".into()); }
    app.s.lock().unwrap().settings = settings.clone();
    open_game(app)?;
    let catalog = read_catalog(app, false, |_| {})?;
    if job.action == "list" {
        return Ok(query(&catalog, job.vehicle.as_deref(), job.images_only.unwrap_or(false),
            job.workshop, job.offered.unwrap_or(false)));
    }

    let id = job.resource_id.ok_or("missing_resource")?;
    let (car, livery) = catalog.vehicles.iter().find_map(|car| {
        car.liveries.iter().find(|l| resource(car, l) == id).map(|l| (car, l))
    }).ok_or("unknown_resource")?;
    let (d, m) = (&livery.diffuse, &livery.mask);
    let key = u64::from_str_radix(if d.is_empty() { m } else { d }, 16).map_err(e("livery"))?;
    let lib = app.lib()?;
    let desc = lib.desc(key)?;
    let mut warnings = Vec::new();
    let needs_model = matches!(job.action.as_str(), "extract" | "preview");
    if needs_model && car.archive.is_some() {
        match model_bytes(app, car.id.clone()) {
            Ok(bytes) => fs::write(dir.join("model.bin"), bytes).map_err(e("model"))?,
            Err(error) => warnings.push(json!({ "code": "MODEL_UNAVAILABLE", "message": error })),
        }
    }
    match job.action.as_str() {
        "extract" => {
            let im = if d.is_empty() {
                lib.stock(key, 0)?
            } else {
                app.art(d, m, "", 0, true)?
            };
            fs::write(dir.join("stock.png"), png(&im)?).map_err(e("stock"))?;
        }
        "build" | "colorize" | "convert" => {
            let input = dir.join("input.png");
            let palette = if job.action == "convert" {
                Some(livery.looks.get(job.look.unwrap_or(0)).ok_or("unknown_look")?.colors.clone())
            } else { None };
            let info = load(app, &input, d, m, palette)?;
            if info["w"] != info["needW"] || info["h"] != info["needH"] {
                return Err("size_mismatch".into());
            }
            let pending = app.s.lock().unwrap().pending.take().ok_or("missing_image")?;
            if job.action == "convert" {
                fs::write(dir.join("zones.png"), png(&pending.image)?).map_err(e("zones"))?;
            } else if job.action == "colorize" {
                let look = livery.looks.get(job.look.unwrap_or(0)).ok_or("unknown_look")?;
                let image = design(pending.image.clone(), &look.colors);
                fs::write(dir.join("art.png"), png(&image)?).map_err(e("art"))?;
            } else {
                for (key, bytes) in replacement_files(&lib, &pending)? {
                    fs::write(dir.join(format!("{key:016X}.dgtex")), bytes).map_err(e("stage"))?;
                }
            }
        }
        "plan" | "preview" => {}
        _ => return Err("unknown_action".into()),
    }
    let mask_matches = if !d.is_empty() && !m.is_empty() {
        let mask = lib.desc(u64::from_str_radix(m, 16).map_err(e("mask"))?)?;
        (mask.w, mask.h) == (desc.w, desc.h)
    } else { false };
    Ok(json!({
        "slot": {
            "resourceId": id, "vehicleId": car.id, "diffuseKey": d, "maskKey": m,
            "kind": if d.is_empty() { "design" } else { "image" },
            "width": desc.w, "height": desc.h, "gameBuild": catalog.signature,
            "maskMatches": mask_matches, "looks": livery.looks.len(), "offer": livery.offer
        },
        "root": app.mods().ok(), "warnings": warnings,
        "dependencies": {
            "game": settings.game, "gameBuild": catalog.signature,
            "vodka": is_vodka(Path::new(&settings.vodka)), "tool": app.tool.is_file(),
            "writableFormat": desc.writable()
        }
    }))
}

pub(super) fn run(app: &App, dir: &Path) {
    let reply = match execute(app, dir) {
        Ok(result) => result,
        Err(error) => json!({ "error": error }),
    };
    let _ = fs::write(dir.join("reply.json"), reply.to_string());
}
