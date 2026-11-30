export const DRAW_FLOWS = {
  third: { id: "third", path: "/third-prize", label: "Giải ba", firstPrizeLabel: "giải ba",
    prizes: Array(15).fill("third"), storageKey: "lucky_draw_2026_v4_third" },
  big: { id: "big", path: "/big-prize", label: "Giải lớn", firstPrizeLabel: "giải nhì",
    prizes: ["second", "first", "special"], storageKey: "lucky_draw_2026_v4_big" },
};

export function flowForPath(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return Object.values(DRAW_FLOWS).find(flow => flow.path === path) || null;
}
