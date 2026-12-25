//! Approximate artwork on vehicles whose only normal workshop slots are zone masks.
use crate::{design, tex::{anyhow_lite::Res, Rgba}};
use rayon::prelude::*;
use std::collections::BTreeMap;

type Pixel = [u8; 4];

/// Sample the same tone and under/over blends as the preview. Keep blue at the
/// centre of the zone so minor compression errors do not select a neighbour.
fn swatches(colors: &str) -> (BTreeMap<[u8; 3], Pixel>, Option<Pixel>) {
    let mut masks: Vec<Pixel> = Vec::new();
    for zone in 0..16 {
        for red in [255, 128, 160, 192, 224] {
            for green in [128, 0, 255, 32, 64, 96, 160, 192, 224] {
                masks.push([red, green, zone * 16 + 8, 255]);
            }
        }
    }
    let strip = Rgba { w: masks.len(), h: 1, px: masks.iter().flatten().copied().collect() };
    let rendered = design(strip, colors);
    let mut palette = BTreeMap::new();
    let mut paint = None;
    for (mask, pixel) in masks.into_iter().zip(rendered.px.chunks_exact(4)) {
        if pixel[3] == 255 {
            palette.entry([pixel[0], pixel[1], pixel[2]]).or_insert(mask);
        } else if pixel[3] == 0 && paint.is_none() {
            paint = Some(mask);
        }
    }
    (palette, paint)
}

fn rgb_index(p: &[u8]) -> usize {
    ((p[0] as usize >> 3) << 10) | ((p[1] as usize >> 3) << 5) | (p[2] as usize >> 3)
}

pub fn convert(image: &mut Rgba, colors: &str) -> Res<()> {
    let (palette, paint) = swatches(colors);
    if palette.is_empty() { return Err("err_palette".into()); }
    let samples: Vec<_> = palette.into_iter().collect();
    // For one-colour designs use the car's paint for the contrasting half of the image.
    let monochrome = samples.len() == 1 && paint.is_some();
    let luminance = |p: &[u8]| 3 * p[0] as u32 + 6 * p[1] as u32 + p[2] as u32;
    let light_ink = luminance(&samples[0].0) >= 1280;
    let threshold = if monochrome {
        let mut sum = 0u64;
        let mut count = 0u64;
        for p in image.px.chunks_exact(4).filter(|p| p[3] >= 128) {
            sum += luminance(p) as u64;
            count += 1;
        }
        (sum / count.max(1)) as u32
    } else { 0 };

    // Nearest visible colour for each RGB555 cell, independent of image size.
    let lookup: Vec<Pixel> = (0..32768i32).into_par_iter().map(|index| {
        let rgb = [index >> 10, index >> 5 & 31, index & 31].map(|n| n * 8 + 4);
        samples.iter().min_by_key(|(tone, _)| {
            (0..3).map(|c| (tone[c] as i32 - rgb[c]).pow(2)).sum::<i32>()
        }).unwrap().1
    }).collect();
    image.px.par_chunks_exact_mut(4).for_each(|p| {
        let use_paint = p[3] < 128 || (monochrome && (luminance(p) >= threshold) != light_ink);
        let nearest = lookup[rgb_index(p)];
        let mask = if use_paint { paint.unwrap_or(nearest) } else { nearest };
        p.copy_from_slice(&mask);
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converted_masks_round_trip_through_the_viewer() {
        let mut image = Rgba { w: 3, h: 1, px: vec![254,0,0,255, 0,0,254,255, 7,9,11,0] };
        let colors = "FF0000.0000FF.x";
        convert(&mut image, colors).unwrap();
        assert_eq!(design(image, colors).px, [255,0,0,255, 0,0,255,255, 0,0,0,0]);
    }
}
