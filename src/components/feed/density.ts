/**
 * Row density of Atividade (DESIGN.md "Density"): a per-viewer preference kept in a cookie, read on
 * the server so the first paint already has it. Comfortable by default. Pure: safe on both sides.
 */
export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];

export const DENSITY_COOKIE = "caldo_density";
/** One year, in seconds. */
export const DENSITY_MAX_AGE = 60 * 60 * 24 * 365;

export function parseDensity(value: string | undefined): Density {
  return value === "compact" ? "compact" : "comfortable";
}

/** Transition type of every change to the timeline's list (filters, period, density, more rows). */
export const FEED_TRANSITION = "feed";
