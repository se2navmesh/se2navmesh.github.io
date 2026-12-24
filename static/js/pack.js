/* Reads the page's packed 3D assets, see tools/pack.py: u32 header length, JSON header, raw arrays. */
const TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array, f32: Float32Array };
const cache = new Map();
export function loadPack(url) {
  if (!cache.has(url)) cache.set(url, read(url).catch((e) => { cache.delete(url); throw e; }));
  return cache.get(url);
}
async function read(url) {
  const res = await fetch(url); if (!res.ok) throw new Error(url + ": " + res.status);
  const buf = await res.arrayBuffer(), n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const out = { ...head };
  for (const [name, [type, at, len]] of Object.entries(head.arrays)) out[name] = new TYPES[type](buf, 4 + n + at, len);
  return out;
}
