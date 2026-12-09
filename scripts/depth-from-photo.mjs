// Estimates the depth of a frontal photo with Depth Anything V2 (small) and writes it for
// scripts/face-from-photo.mjs (--depth). It needs the model's library, which the site itself does not:
//   npm i --no-save @huggingface/transformers@3.7.5
//   node scripts/depth-from-photo.mjs photo.jpg depth.bin [top] [bottom]
// The model (about 100 MB) is downloaded on the first run.
//
// depth of a photo with Depth Anything V2 (small): the photo's rows top..bottom are cropped (the head and
// shoulders, so the face gets the model's detail) and their depth written as depth.bin:
// uint32 width, height, left, top, cropWidth, cropHeight; then float32 per pixel, 0 far .. 1 near
import { pipeline, RawImage } from "@huggingface/transformers";
import { writeFileSync } from "node:fs";
import sharp from "sharp";
const [src, out, top = "700", bottom = "2100"] = process.argv.slice(2);
const meta = await sharp(src).metadata();
const T = +top, B = Math.min(meta.height, +bottom);
const crop = await sharp(src).extract({ left: 0, top: T, width: meta.width, height: B - T }).png().toBuffer();
const est = await pipeline("depth-estimation", "onnx-community/depth-anything-v2-small", { dtype: "fp32" });
const img = await RawImage.fromBlob(new Blob([crop]));
const { predicted_depth } = await est(img);
const [h, w] = predicted_depth.dims.slice(-2);
const d = predicted_depth.data;
let lo = Infinity, hi = -Infinity; for (const v of d) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
const head = new Uint32Array([w, h, 0, T, meta.width, B - T]);
const body = new Float32Array(w * h); for (let i = 0; i < w * h; i++) body[i] = (d[i] - lo) / (hi - lo);
writeFileSync(out, Buffer.concat([Buffer.from(head.buffer), Buffer.from(body.buffer)]));
// and a picture of it, to look at
const pic = Buffer.alloc(w * h); for (let i = 0; i < w * h; i++) pic[i] = Math.round(body[i] * 255);
await sharp(pic, { raw: { width: w, height: h, channels: 1 } }).png().toFile(out.replace(/\.bin$/, ".png"));
console.log("depth", w, "x", h, "of rows", T, "-", B, "->", out);
