// check-demo-videos.mjs — guard for the silent demos on how-to-use.html
// (scripts/demo-videos/demos.json).
//
// Every demo needs a desktop and a phone cut, each with an MP4, a poster and
// WEBVTT captions; each MP4's length must be sane and the desktop one must
// match "seconds"; how-to-use.html must show each demo. Any other file left in
// assets/video/ that neither registry names is an error, so a withdrawn
// recording cannot stay published by accident.
//
// Run: node scripts/check-demo-videos.mjs   (exit 1 on any failure)

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const { demos } = JSON.parse(read("scripts/demo-videos/demos.json"));
const registry = JSON.parse(read("data/videos.json"));
const page = read("how-to-use.html");

// Length in seconds from the MP4 movie header (mvhd) box.
function mp4Seconds(path) {
  const b = readFileSync(join(ROOT, path));
  const i = b.indexOf("mvhd", 0, "latin1");
  if (i < 0) return NaN;
  const v1 = b[i + 4] === 1;
  const scale = b.readUInt32BE(i + (v1 ? 24 : 16));
  const length = v1 ? Number(b.readBigUInt64BE(i + 28)) : b.readUInt32BE(i + 20);
  return length / scale;
}

const failures = [];
const known = new Set(registry.videos.flatMap((v) => [v.src, v.poster, v.captions]));
for (const d of demos) {
  for (const f of ["id", "name", "description", "creditText", "seconds"]) {
    if (!d[f]) failures.push(`${d.id || "(no id)"}: missing field ${f}`);
  }
  for (const cut of ["", "-tall"]) {
    const base = `assets/video/${d.id}${cut}`;
    const files = [`${base}.mp4`, `${base}-poster.jpg`, `${base}.vtt`];
    files.forEach((f) => known.add(f));
    const missing = files.filter((f) => !existsSync(join(ROOT, f)));
    if (missing.length) {
      failures.push(`${d.id}: missing ${missing.join(", ")}`);
      continue;
    }
    const vtt = read(`${base}.vtt`);
    if (!vtt.startsWith("WEBVTT") || !vtt.includes("-->")) failures.push(`${base}.vtt: not a WEBVTT file with cues`);
    const seconds = mp4Seconds(`${base}.mp4`);
    if (!(seconds >= 5 && seconds <= 90)) failures.push(`${base}.mp4: length ${seconds} s is outside 5 to 90 s`);
    else if (!cut && Math.abs(seconds - d.seconds) > 1) failures.push(`${base}.mp4: ${seconds.toFixed(1)} s, demos.json says ${d.seconds} s`);
  }
  if (!page.includes(`data-demo="${d.id}"`)) failures.push(`${d.id}: not shown on how-to-use.html`);
}
if (existsSync(join(ROOT, "assets/video"))) {
  for (const name of readdirSync(join(ROOT, "assets/video"))) {
    if (/\.(mp4|jpg|vtt)$/.test(name) && !known.has(`assets/video/${name}`))
      failures.push(`assets/video/${name}: in no video registry`);
  }
}

if (failures.length) {
  console.error("check-demo-videos: FAIL");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`check-demo-videos: OK (${demos.length} demos, desktop and phone cuts)`);
