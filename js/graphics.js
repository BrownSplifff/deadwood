const dpr = globalThis.devicePixelRatio || 1;
export const QUALITY = {
  low:    { pr: 0.75, shadows: 0,    treeFrac: 0.5,  lodNear: 22, grassDensity: 1, grassRadius: 22, fog: 62, maxZ: 4, ambient: 1, zShadow: false, particles: 150, mist: 8 },
  medium: { pr: 1,    shadows: 1024, treeFrac: 0.75, lodNear: 38, grassDensity: 2, grassRadius: 34, fog: 78, maxZ: 5, ambient: 2, zShadow: false, particles: 250, mist: 16 },
  high:   { pr: Math.min(dpr, 1.5), shadows: 2048, treeFrac: 1, lodNear: 54, grassDensity: 3, grassRadius: 46, fog: 102, maxZ: 7, ambient: 2, zShadow: true, particles: 320, mist: 26 },
};
QUALITY.high.finish = { ao: .24, bloom: .055, vignette: .06 };
QUALITY.ultra = { ...QUALITY.high, pr: Math.min(dpr, 2), finish: { ao: .32, bloom: .08, vignette: .08 } };
