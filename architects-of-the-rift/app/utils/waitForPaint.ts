// INTERNATIONALS §1: după ce un handler setează `loading`, așteaptă un frame desenat, ca spinner-ul să apară înainte
// de un calcul sincron lung (rAF rulează înainte de paint, setTimeout după el).
export function waitForPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
