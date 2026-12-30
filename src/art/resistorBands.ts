const DIGIT_COLORS = [
  '#1e293b', // 0 black
  '#78350f', // 1 brown
  '#dc2626', // 2 red
  '#ea580c', // 3 orange
  '#eab308', // 4 yellow
  '#16a34a', // 5 green
  '#2563eb', // 6 blue
  '#7c3aed', // 7 violet
  '#64748b', // 8 grey
  '#f8fafc', // 9 white
];

export function getResistorColorBands(ohms: number): [string, string, string, string] {
  const safeOhms = Number.isFinite(ohms) && ohms > 0 ? ohms : 1000;
  const exp = Math.floor(Math.log10(safeOhms));
  // Normalize to two significant digits [10..99]
  let sig = Math.round(safeOhms / Math.pow(10, exp - 1));
  let multPower = exp - 1;
  if (sig >= 100) {
    sig = Math.round(sig / 10);
    multPower += 1;
  }
  if (sig < 10) {
    sig = 10;
  }

  const d1 = Math.min(9, Math.max(0, Math.floor(sig / 10)));
  const d2 = Math.min(9, Math.max(0, sig % 10));

  let multColor = '#d4af37'; // 10^-1 gold
  if (multPower <= -2) {
    multColor = '#94a3b8'; // 10^-2 silver
  } else if (multPower === -1) {
    multColor = '#d4af37'; // 10^-1 gold
  } else {
    multColor = DIGIT_COLORS[Math.min(9, multPower)] ?? '#1e293b';
  }

  return [DIGIT_COLORS[d1], DIGIT_COLORS[d2], multColor, '#d4af37'];
}
