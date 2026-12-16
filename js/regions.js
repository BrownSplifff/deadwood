export const chunk = (v) => Math.floor((v + 2000) / 100);
export const nearby = (a, b, r = 1) =>
  Math.abs(chunk(a.x) - chunk(b.x)) <= r && Math.abs(chunk(a.z) - chunk(b.z)) <= r;
export function climate(seconds, seed) {
  const t = (seconds + (seed % 120)) % 420;
  const sand = (seconds + (seed % 90)) % 510;
  const phase = seconds % 1200;
  return {
    rainState: t < 300 ? 'clear' : t < 360 ? 'moderate' : 'thunderstorm',
    sandState:
      sand < 345
        ? 'clear'
        : sand < 365
          ? 'warning'
          : sand < 385
            ? 'approaching'
            : sand < 490
              ? 'active'
              : 'fading',
    sandTime: sand < 385 ? 385 - sand : 510 - sand,
    daylight: Math.max(0, -Math.cos((phase * Math.PI) / 600)),
    red: phase >= 1080,
  };
}
