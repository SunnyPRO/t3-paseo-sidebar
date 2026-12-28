/** T3 Code's filled status icons: a solid Lucide silhouette with the glyph cut out of it. */
const DISC = '<circle cx="12" cy="12" r="10"/>';
const SHIELD =
  '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>';
const BUBBLE = '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
const PERSON = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0z"/>';

/**
 * The glyph is painted in the sidebar's color, not cut with an SVG mask: a mask is found by id, so
 * every copy of an icon would depend on the first one in the page, also while that one is hidden.
 */
function filled(shape: string, glyph: string, cutout: string) {
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><g stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shape}</g><path d="${glyph}" fill="none" stroke="${cutout}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
}

export type StatusIcon = string | { svg: string };

function createStatusIcons(cutout: string) {
  return {
    done: filled(DISC, "m7.5 12 3 3 6-6", cutout),
    failed: filled(DISC, "M12 7v5.5M12 16.5h.01", cutout),
    input: filled(DISC, "M9.1 9a3 3 0 0 1 5.82 1c0 2-2.91 3-2.91 3M12 17h.01", cutout),
    approval: filled(SHIELD, "M12 8v4M12 16h.01", cutout),
    needsYou: filled(PERSON, "", cutout),
    replied: filled(BUBBLE, "M8 8h8M8 12h5", cutout),
    working: "CircleDashed",
    waiting: "CircleDotDashed",
  };
}

const cache = new Map<string, ReturnType<typeof createStatusIcons>>();

export function statusIcons(cutout: string) {
  let icons = cache.get(cutout);
  if (!icons) cache.set(cutout, (icons = createStatusIcons(cutout)));
  return icons;
}
