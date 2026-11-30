const files = import.meta.glob("../assets/screens/*.jpg", { eager: true, import: "default" });

export const SCREEN_IMAGES = Object.values(files);

export function imagesForPrizes(prizes) {
  const active = new Set(prizes);
  return Object.entries(files).filter(([path]) => active.has(path.split("/").at(-1).split("-")[0]))
    .map(([, src]) => src);
}

export function screenImage(prize, screen) {
  return files[`../assets/screens/${prize}-${screen}.jpg`];
}
