//! Turns the game's vehicle model into a small buffer for the 3D view.
//! Layout: u32 json length, json, then the raw arrays the json describes.
use crate::catalog::Tool;
use crate::tex::anyhow_lite::*;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;

const BODY: &str = "hash_4AA38282";
const GLASS: &str = "hash_FA9CC069";

struct Gltf { j: Value, b: Vec<u8> }
impl Gltf {
    fn floats(&self, i: &Value) -> Option<(Vec<f32>, usize)> {
        let a = &self.j["accessors"][i.as_u64()? as usize];
        let v = &self.j["bufferViews"][a["bufferView"].as_u64()? as usize];
        let n = match a["type"].as_str()? { "SCALAR" => 1, "VEC2" => 2, "VEC3" => 3, _ => 4 };
        let ct = a["componentType"].as_u64()?;
        let s = match ct { 5121 => 1, 5123 => 2, _ => 4 };
        let norm = a["normalized"].as_bool().unwrap_or(false);
        let stride = v["byteStride"].as_u64().unwrap_or((s * n) as u64) as usize;
        let o = (v["byteOffset"].as_u64().unwrap_or(0) + a["byteOffset"].as_u64().unwrap_or(0)) as usize;
        let mut out = Vec::with_capacity(a["count"].as_u64()? as usize * n);
        for k in 0..a["count"].as_u64()? as usize { for c in 0..n {
            let q = self.b.get(o + k * stride + c * s..)?.get(..s)?;
            out.push(match ct {
                5126 => f32::from_le_bytes(q.try_into().ok()?),
                5125 => u32::from_le_bytes(q.try_into().ok()?) as f32, // indices stay below 2^24
                5123 => { let x = u16::from_le_bytes(q.try_into().ok()?) as f32; if norm { x / 65535.0 } else { x } }
                _ => { let x = q[0] as f32; if norm { x / 255.0 } else { x } }
            });
        } }
        Some((out, n))
    }
}

fn mul(a: &[f32; 16], b: &[f32; 16]) -> [f32; 16] {
    let mut r = [0.0; 16];
    for c in 0..4 { for w in 0..4 { r[c * 4 + w] = (0..4).map(|k| a[k * 4 + w] * b[c * 4 + k]).sum(); } }
    r
}
fn local(n: &Value) -> [f32; 16] {
    let g = |k: &str, i: usize, d: f32| n[k][i].as_f64().map_or(d, |x| x as f32);
    if n["matrix"].is_array() { return std::array::from_fn(|i| g("matrix", i, 0.0)); }
    let (x, y, z, w) = (g("rotation", 0, 0.), g("rotation", 1, 0.), g("rotation", 2, 0.), g("rotation", 3, 1.));
    let s = [g("scale", 0, 1.), g("scale", 1, 1.), g("scale", 2, 1.)];
    [(1. - 2. * (y * y + z * z)) * s[0], 2. * (x * y + z * w) * s[0], 2. * (x * z - y * w) * s[0], 0.,
     2. * (x * y - z * w) * s[1], (1. - 2. * (x * x + z * z)) * s[1], 2. * (y * z + x * w) * s[1], 0.,
     2. * (x * z + y * w) * s[2], 2. * (y * z - x * w) * s[2], (1. - 2. * (x * x + y * y)) * s[2], 0.,
     g("translation", 0, 0.), g("translation", 1, 0.), g("translation", 2, 0.), 1.]
}

#[derive(Default)]
struct Group { pos: Vec<f32>, nor: Vec<f32>, uv: Vec<f32>, bone: Vec<u16>, idx: Vec<u32>, map: HashMap<(usize, u32), u32> }

pub fn export(tool: &Tool, archive: &str, model: &str, tmp: &Path) -> Res<Vec<u8>> {
    let dir = tool.export(&format!("levels.rpf/{archive}/{model}"), tmp)?;
    let read = |x: &str| std::fs::read(dir.join(format!("{model}.{x}"))).map_err(e("model"));
    let g = Gltf { j: serde_json::from_slice(&read("gltf")?).map_err(e("model"))?, b: read("bin")? };
    let _ = std::fs::remove_dir_all(tmp);
    let none = vec![];
    let nodes = g.j["nodes"].as_array().unwrap_or(&none);
    // world matrices, for the wheels
    let mut world = vec![None; nodes.len()];
    let mut parent = vec![usize::MAX; nodes.len()];
    for (i, n) in nodes.iter().enumerate() { for c in n["children"].as_array().unwrap_or(&none) { parent[c.as_u64().unwrap_or(0) as usize] = i; } }
    fn at(i: usize, n: &[Value], p: &[usize], w: &mut Vec<Option<[f32; 16]>>) -> [f32; 16] {
        if let Some(m) = w[i] { return m; }
        let l = local(&n[i]);
        let m = if p[i] == usize::MAX { l } else { mul(&at(p[i], n, p, w), &l) };
        w[i] = Some(m); m
    }
    let mut wheels = vec![];
    for (i, n) in nodes.iter().enumerate() {
        let name = n["name"].as_str().unwrap_or("");
        if name.starts_with("wheel_") && name.len() <= 9 && !name.contains("turn") {
            let m = at(i, nodes, &parent, &mut world); wheels.push(json!([name, m[12], m[13], m[14]]));
        }
    }
    let joints: Vec<usize> = g.j["skins"][0]["joints"].as_array().unwrap_or(&none).iter().map(|x| x.as_u64().unwrap_or(0) as usize).collect();
    let mut bones: Vec<String> = vec!["".into()];
    let mut bone_id: HashMap<String, u16> = HashMap::new();
    let mut groups = [Group::default(), Group::default(), Group::default()]; // paint, trim, glass
    let mut prim_no = 0;
    for m in g.j["meshes"].as_array().unwrap_or(&none) { for p in m["primitives"].as_array().unwrap_or(&none) {
        prim_no += 1;
        let r = &g.j["materials"][p["material"].as_u64().unwrap_or(0) as usize]["extras"]["rage"];
        if p["extras"]["rage"]["lod"].as_str().is_some_and(|l| l != "lod0") { continue; }
        let shader = r["shader"].as_str().unwrap_or("");
        let a = &p["attributes"];
        let (Some((pos, _)), Some((nor, _)), Some((idx, _))) = (g.floats(&a["POSITION"]), g.floats(&a["NORMAL"]), g.floats(&p["indices"])) else { continue };
        let uv = g.floats(&a["TEXCOORD_2"]).map(|x| x.0);
        let sk = g.floats(&a["JOINTS_0"]).zip(g.floats(&a["WEIGHTS_0"]));
        let bone_of = |v: usize| -> &str {
            let Some(((j, n), (w, k))) = &sk else { return "" };
            let b = (0..(*n).min(*k)).max_by(|&x, &y| w[v * k + x].total_cmp(&w[v * k + y])).unwrap_or(0);
            joints.get(j[v * n + b] as usize).and_then(|&q| nodes[q]["name"].as_str()).unwrap_or("")
        };
        for t in idx.chunks_exact(3) {
            let t = [t[0] as usize, t[1] as usize, t[2] as usize];
            let mut k = if shader == GLASS { 2 } else { 1 };
            if let (Some(u), true) = (&uv, shader == BODY) {
                let q = t.map(|v| (u[v * 2], u[v * 2 + 1]));
                let area = ((q[1].0 - q[0].0) * (q[2].1 - q[0].1) - (q[2].0 - q[0].0) * (q[1].1 - q[0].1)).abs();
                if area > 1e-9 && q.iter().all(|c| (-0.001..=1.001).contains(&c.0) && (-0.001..=1.001).contains(&c.1)) { k = 0; }
            }
            let gr = &mut groups[k];
            for v in t {
                let n = gr.map.len() as u32;
                let id = *gr.map.entry((prim_no, v as u32)).or_insert_with(|| {
                    gr.pos.extend_from_slice(&pos[v * 3..v * 3 + 3]);
                    gr.nor.extend_from_slice(&nor[v * 3..v * 3 + 3]);
                    if k == 0 {
                        gr.uv.extend_from_slice(&uv.as_ref().unwrap()[v * 2..v * 2 + 2]);
                        let b = bone_of(v);
                        let q = *bone_id.entry(b.to_string()).or_insert_with(|| { bones.push(b.to_string()); (bones.len() - 1) as u16 });
                        gr.bone.push(q);
                    }
                    n
                });
                gr.idx.push(id);
            }
        }
    } }
    let mut body: Vec<u8> = vec![];
    let mut put = |b: Vec<u8>, n: usize| { let o = body.len(); body.extend(b); while body.len() % 4 != 0 { body.push(0); } json!([o, n]) };
    let f = |v: &Vec<f32>| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>();
    let gs: Vec<Value> = groups.iter().map(|g| json!({
        "pos": put(f(&g.pos), g.pos.len()), "nor": put(f(&g.nor), g.nor.len()), "uv": put(f(&g.uv), g.uv.len()),
        "bone": put(g.bone.iter().flat_map(|x| x.to_le_bytes()).collect(), g.bone.len()),
        "idx": put(g.idx.iter().flat_map(|x| x.to_le_bytes()).collect(), g.idx.len()),
    })).collect();
    let mut head = serde_json::to_vec(&json!({ "groups": gs, "bones": bones, "wheels": wheels })).map_err(e("model"))?;
    while head.len() % 4 != 0 { head.push(b' '); }
    let mut out = (head.len() as u32).to_le_bytes().to_vec();
    out.extend(head); out.extend(body);
    Ok(out)
}
