import { decode, digest, check, writePNG } from './io.mjs';
import { coverage } from './geometry.mjs';

export function revision(resourceId, bytes) {
  return digest(Buffer.concat([Buffer.from(resourceId+'\0'),bytes]));
}

export function validate(slot, model, bytes, options = {}) {
  const { resourceId, width, height } = slot;
  const report = { resourceId, revisionId: revision(resourceId,bytes), expected: [width,height],
    actual: null, alpha: null, findings: [], valid: false };
  const finding = (severity,code,extra = {}) => report.findings.push({ severity,code,...extra });
  let image;
  try {
    image = decode(bytes);
  } catch (error) {
    finding('error','PNG_DECODE',{ message: error.message });
    return { report };
  }
  report.actual = [image.width,image.height];
  const matches = image.width === width && image.height === height;
  if (!matches) finding('error','SIZE_MISMATCH',{ expected: report.expected, actual: report.actual });
  const alpha = report.alpha = { transparent: 0, partial: 0, opaque: 0 };
  const overlay = options.overlay && { ...image, data: Buffer.from(image.data) };
  const regions = (options.protected || []).map(([x,y,w,h]) => {
    check([x,y,w,h].every(Number.isInteger) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
      x+w <= width && y+h <= height, 'INVALID_REGION');
    return { x,y,w,h, lost: 0 };
  });
  const uv = model && matches ? coverage(model,width,height) : null;
  if (!model) finding('info','FLAT_ONLY');
  if (uv?.overlapPixels) finding('warning','SHARED_UV',{ panels: [...uv.shared], pixels: uv.overlapPixels });
  let left = width, top = height, right = -1, bottom = -1, lost = 0;
  for (let p = 0; p < image.width*image.height; p++) {
    const a = image.data[4*p+3];
    if (a === 0) alpha.transparent++;
    else if (a === 255) alpha.opaque++;
    else alpha.partial++;
    if (!uv || uv.owner[p] !== -1 || !a) continue;
    const x = p%width, y = Math.floor(p/width);
    left = Math.min(left,x); right = Math.max(right,x);
    top = Math.min(top,y); bottom = Math.max(bottom,y);
    lost++;
    if (overlay) overlay.data.writeUInt32BE(0xff194aff,p*4);
    for (const r of regions) {
      if (x >= r.x && x < r.x+r.w && y >= r.y && y < r.y+r.h) r.lost++;
    }
  }
  if (!alpha.partial && !alpha.opaque) finding('error','FULLY_TRANSPARENT');
  if (slot.diffuseKey && (!slot.maskKey || slot.maskMatches === false) && (alpha.partial || alpha.transparent)) {
    finding('warning','ALPHA_IGNORED');
  }
  if (lost) finding('warning','OUTSIDE_UV',{ pixels: lost, box: [left,top,right-left+1,bottom-top+1] });
  for (const {x,y,w,h,lost} of regions) {
    if (lost) finding('error','PROTECTED_CLIPPED',{ pixels: lost, box: [x,y,w,h] });
  }
  if (overlay) report.overlay = writePNG(options.overlay,overlay);
  report.valid = !report.findings.some(item => item.severity === 'error');
  return { image, report };
}
