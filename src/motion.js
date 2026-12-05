// Systemeinstellung „Bewegung reduzieren“: Animationen laufen dann (nahezu) ohne Dauer.
export const REDUCED =
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;
export const dur = (ms) => (REDUCED ? 1 : ms);
export const SCROLL = REDUCED ? "auto" : "smooth";
