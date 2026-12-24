// GAME_SETUP §6.1 — logo-ul echipei create: încărcat de user, redesenat pe canvas la cel mult 256×256 (fără
// deformare) și salvat ca WebP (data URL, țintă ≤ 60.000 de caractere) în cheia lui, `rift-custom-team-logo` (nu în
// `rift-draft-save`, care se parsează des și se trimite la worker). Fișierul original nu se păstrează.

import { readStorageItem, safeRemoveItem, safeSetItem } from "./safeStorage";
import { readCached } from "./storageCache";
import { notifyCustomTeamSetup } from "./customTeamSetup";

export const CUSTOM_TEAM_LOGO_KEY = "rift-custom-team-logo";
/** În setup (înainte de READY), logo-ul stă în sessionStorage. */
const SETUP_LOGO_KEY = "rift-custom-team-logo-setup";

export const LOGO_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const LOGO_MAX_SIZE = 256;
export const LOGO_MAX_CHARS = 60_000;
export const LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";

/** Logo-ul salvat al echipei create (data URL), sau null → badge-ul cu abrevierea. */
export const readCustomTeamLogo = (): string | null =>
  typeof window === "undefined" ? null : readCached(CUSTOM_TEAM_LOGO_KEY, () => readStorageItem(CUSTOM_TEAM_LOGO_KEY));

/** false = nu s-a putut salva (memoria plină): jocul pornește cu badge-ul. */
export function writeCustomTeamLogo(dataUrl: string | null): boolean {
  if (dataUrl === null) {
    safeRemoveItem(CUSTOM_TEAM_LOGO_KEY);
    return true;
  }
  return safeSetItem(CUSTOM_TEAM_LOGO_KEY, dataUrl);
}

export function readSetupLogo(): string | null {
  try {
    return sessionStorage.getItem(SETUP_LOGO_KEY);
  } catch {
    return null;
  }
}

export function writeSetupLogo(dataUrl: string | null) {
  try {
    if (dataUrl === null) sessionStorage.removeItem(SETUP_LOGO_KEY);
    else sessionStorage.setItem(SETUP_LOGO_KEY, dataUrl);
  } catch {
    // sessionStorage plin / indisponibil: logo-ul se pierde, rămâne badge-ul.
  }
  notifyCustomTeamSetup();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be read."));
    image.src = url;
  });
}

/**
 * Fișierul ales → data URL WebP de cel mult LOGO_MAX_CHARS caractere. Încearcă calități descrescătoare, apoi
 * dimensiuni mai mici. Aruncă cu un mesaj pentru user dacă fișierul nu e acceptat sau nu încape.
 */
export const processLogoFile = (file: File): Promise<string> =>
  processImageFile(file, { sides: [LOGO_MAX_SIZE, 192, 128], maxChars: LOGO_MAX_CHARS, tooDetailed: "Try a simpler logo." });

/**
 * Comun pentru logo (fără deformare, latura cea mai mare ≤ `sides[i]`) și poza jucătorului creat (`square`: decupată
 * pe centru, exact `sides[i]`×`sides[i]`, LEAGUE_EDITOR §C.2).
 */
export async function processImageFile(
  file: File,
  { sides, maxChars, square = false, tooDetailed }: { sides: number[]; maxChars: number; square?: boolean; tooDetailed: string },
): Promise<string> {
  if (!LOGO_ACCEPT.split(",").includes(file.type)) throw new Error("Use a PNG, JPG, WebP or SVG image.");
  if (file.size > LOGO_MAX_FILE_BYTES) throw new Error("The image is larger than 5 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const width = image.naturalWidth || sides[0];
    const height = image.naturalHeight || sides[0];
    for (const maxSide of sides) {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The image could not be processed.");
      if (square) {
        const crop = Math.min(width, height);
        canvas.width = maxSide;
        canvas.height = maxSide;
        context.drawImage(image, (width - crop) / 2, (height - crop) / 2, crop, crop, 0, 0, maxSide, maxSide);
      } else {
        const scale = Math.min(1, maxSide / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
      }
      for (const quality of [0.9, 0.8, 0.65, 0.5]) {
        const dataUrl = canvas.toDataURL("image/webp", quality);
        // Fără WebP (unele browsere scriu PNG): se acceptă dacă încape.
        if (dataUrl.length <= maxChars && dataUrl.startsWith("data:image/")) return dataUrl;
      }
    }
    throw new Error(`The image is too detailed to store. ${tooDetailed}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Text lizibil pe culoarea echipei: negru pe culori deschise, alb pe culori închise. */
export function readableTextColor(hex: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return "#fff";
  const value = parseInt(match[1], 16);
  const channel = (shift: number) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  // 0,179 = pragul la care contrastul cu negru și cu alb e egal (WCAG).
  return luminance > 0.179 ? "#0B0B0F" : "#FFFFFF";
}
