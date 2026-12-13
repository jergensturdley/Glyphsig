// Sealpost was renamed Glyphsig. Settings written for the old name still
// work: each SEALPOST_X fills GLYPHSIG_X when that is unset. Imported first by
// every module that reads GLYPHSIG_* so the mapping exists before any read.
const LEGACY = "SEALPOST_";
let warned = false;
for (const [k, v] of Object.entries(process.env)) {
  if (!k.startsWith(LEGACY) || v === undefined) continue;
  const next = `GLYPHSIG_${k.slice(LEGACY.length)}`;
  if (process.env[next] === undefined) {
    process.env[next] = v;
    if (!warned) {
      console.warn(`[glyphsig] ${k} and other SEALPOST_* settings are deprecated; rename them to GLYPHSIG_*.`);
      warned = true;
    }
  }
}
export {};
