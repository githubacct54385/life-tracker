import type { IconName } from "../ui/Icon";

export type Destination = { label: string; path: string; icon: IconName };

// ADR-0017 as amended by ADR-0021. There is no Money destination.
export const HOME: Destination = { label: "Home", path: "/", icon: "home" };
export const GIVING: Destination = { label: "Giving", path: "/giving", icon: "giving" };
export const HEALTH: Destination = { label: "Health", path: "/health", icon: "health" };
export const CAR: Destination = { label: "Car", path: "/car", icon: "car" };
export const MORE: Destination = { label: "More", path: "/more", icon: "more" };
export const SETTINGS: Destination = { label: "Settings", path: "/settings", icon: "settings" };

/** Groceries is reached from More and from Home, not from a tab (GRO-01). */
export const GROCERIES_PATH = "/groceries";
/** Homework is reached from More and from Home, not from a tab (HWK-01). */
export const HOMEWORK_PATH = "/homework";

/**
 * The main menu at every width: the phone tab bar, the tablet icon rail and the desktop sidebar all list these five, so a person can reach
 * the same features on any screen. Settings, Groceries and Homework are inside More (ADR-0017 as amended by ADR-0030).
 */
export const MAIN_NAV: Destination[] = [HOME, GIVING, HEALTH, CAR, MORE];

/** The public demo offers only these four screens (SET-10). */
export const DEMO_NAV: Destination[] = [HOME, GIVING, HEALTH, CAR];

export type NavKind = "tabs" | "rail" | "sidebar";

// Breakpoints from AGENTS.md: phone under 640, tablet 640 to 1023, desktop 1024 and up.
export const RAIL_MIN = 640;
export const SIDEBAR_MIN = 1024;

/** Which destination is highlighted. Settings, Groceries and Homework belong to More, at every width. */
export function isActive(dest: Destination, pathname: string): boolean {
  const inMore = pathname === SETTINGS.path || pathname === GROCERIES_PATH || pathname === HOMEWORK_PATH || pathname.startsWith(HOMEWORK_PATH + "/");
  const current = inMore ? MORE.path : pathname;
  return dest.path === "/" ? current === "/" : current === dest.path || current.startsWith(dest.path + "/");
}
