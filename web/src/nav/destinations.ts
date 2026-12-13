import { DEFAULT_MENU_ITEMS, inMenuOrder, type MenuItem } from "@life-tracker/shared";
import type { IconName } from "../ui/Icon";

export type Destination = { label: string; path: string; icon: IconName; description: string };

// ADR-0017 as amended by ADR-0021, ADR-0032, ADR-0033 and ADR-0034. There is no Money destination.
export const HOME: Destination = { label: "Home", path: "/", icon: "home", description: "" };
export const GIVING: Destination = { label: "Giving", path: "/giving", icon: "giving", description: "Gifts and special contributions, with totals" };
export const GROCERIES: Destination = { label: "Groceries", path: "/groceries", icon: "cart", description: "Your shopping list: add items and tick them off" };
export const CAR: Destination = { label: "Car", path: "/car", icon: "car", description: "Odometer, mileage stats and maintenance" };
export const HOMEWORK: Destination = { label: "Homework", path: "/homework", icon: "homework", description: "Plans with daily tasks, and what was done each day" };
export const PASSES: Destination = { label: "Passes", path: "/passes", icon: "passes", description: "Memberships and season passes: what each visit costs and when you break even" };
export const MORE: Destination = { label: "More", path: "/more", icon: "more", description: "" };
export const SETTINGS: Destination = { label: "Settings", path: "/settings", icon: "settings", description: "Appearance, time zone, menu and sign out" };

export const GROCERIES_PATH = GROCERIES.path;
export const HOMEWORK_PATH = HOMEWORK.path;

/** The items a person can put in the menu (ADR-0033). The ones they leave out are found on the More page. */
export const MENU_DESTINATIONS: Record<MenuItem, Destination> = { giving: GIVING, groceries: GROCERIES, car: CAR, homework: HOMEWORK, passes: PASSES };

/**
 * The main menu at every width: the phone tab bar, the tablet icon rail and the desktop sidebar all list these five, so a person can reach
 * the same features on any screen. Home and More are always there, with the three items the person chose between them (Giving, Groceries
 * and Car until they choose). Whatever is left out, and Settings, is inside More (ADR-0017 as amended by ADR-0030 and ADR-0033).
 */
export function mainNav(items: readonly MenuItem[] | null = null): Destination[] {
  return [HOME, ...inMenuOrder(items ?? DEFAULT_MENU_ITEMS).map((item) => MENU_DESTINATIONS[item]), MORE];
}

/** The menu a person gets before choosing. */
export const MAIN_NAV: Destination[] = mainNav();

/** The items that are not in the menu, in menu order: the More page lists them (ADR-0033). */
export function moreItems(items: readonly MenuItem[] | null = null): Destination[] {
  const chosen = inMenuOrder(items ?? DEFAULT_MENU_ITEMS);
  return inMenuOrder(Object.keys(MENU_DESTINATIONS) as MenuItem[]).filter((item) => !chosen.includes(item)).map((item) => MENU_DESTINATIONS[item]);
}

/** The public demo offers only these three screens (SET-10). */
export const DEMO_NAV: Destination[] = [HOME, GIVING, CAR];

export type NavKind = "tabs" | "rail" | "sidebar";

// Breakpoints from AGENTS.md: phone under 640, tablet 640 to 1023, desktop 1024 and up.
export const RAIL_MIN = 640;
export const SIDEBAR_MIN = 1024;

const within = (dest: Destination, pathname: string) => pathname === dest.path || pathname.startsWith(dest.path + "/");

/** Which destination is highlighted. Settings, and any item that is not in the menu, belong to More, at every width. */
export function isActive(dest: Destination, pathname: string, items: readonly MenuItem[] | null = null): boolean {
  const inMore = pathname === SETTINGS.path || moreItems(items).some((d) => within(d, pathname));
  const current = inMore ? MORE.path : pathname;
  return dest.path === "/" ? current === "/" : within(dest, current);
}
