/**
 * Structures that can be located with the bundled Cubiomes engine.
 *
 * Only overworld structure types whose positions are deterministic region
 * attempts are listed. Strongholds, mineshafts, desert wells, amethyst geodes
 * and dimension-specific structures use other finders that the bundled engine
 * does not expose, so they are intentionally absent.
 */

export const STRUCTURES = Object.freeze([
  {
    name: "village",
    label: "村庄",
    labelEn: "Village",
    icon: "🏘️",
    color: "#f4c95d",
    group: "overworld",
    defaultLayer: true,
  },
  { name: "pillager_outpost", label: "掠夺者前哨站", labelEn: "Pillager Outpost", icon: "🏹", color: "#df8c63", group: "overworld" },
  { name: "desert_pyramid", label: "沙漠神殿", labelEn: "Desert Pyramid", icon: "🏜️", color: "#e8b768", group: "overworld" },
  { name: "jungle_pyramid", label: "丛林神庙", labelEn: "Jungle Temple", icon: "🗿", color: "#77bf78", group: "overworld" },
  { name: "swamp_hut", label: "沼泽小屋", labelEn: "Swamp Hut", icon: "🧙", color: "#9aae69", group: "overworld" },
  { name: "igloo", label: "雪屋", labelEn: "Igloo", icon: "❄️", color: "#b9e4f2", group: "overworld" },
  { name: "ocean_ruin", label: "海底废墟", labelEn: "Ocean Ruins", icon: "⚓", color: "#64b9c9", group: "overworld" },
  { name: "shipwreck", label: "沉船", labelEn: "Shipwreck", icon: "⛵", color: "#b9946c", group: "overworld" },
  { name: "monument", label: "海底神殿", labelEn: "Ocean Monument", icon: "🔱", color: "#4fcfbf", group: "overworld" },
  { name: "mansion", label: "林地府邸", labelEn: "Woodland Mansion", icon: "🏰", color: "#b28ad8", group: "overworld" },
  { name: "ruined_portal", label: "废弃传送门", labelEn: "Ruined Portal", icon: "🌀", color: "#c28ae7", group: "overworld" },
  { name: "ancient_city", label: "远古城市", labelEn: "Ancient City", icon: "🕯️", color: "#6c8fb0", group: "overworld" },
  { name: "trail_ruins", label: "古迹废墟", labelEn: "Trail Ruins", icon: "🧱", color: "#c59c72", group: "overworld" },
  { name: "trial_chambers", label: "试炼密室", labelEn: "Trial Chambers", icon: "⚔️", color: "#e0a45f", group: "overworld" },
]);

export const STRUCTURE_BY_NAME = Object.freeze(
  Object.fromEntries(STRUCTURES.map((structure) => [structure.name, structure])),
);

/** Friendly names that can appear on a new 1.21 world. */
export const DEFAULT_FINDER_TARGETS = Object.freeze(["village"]);
