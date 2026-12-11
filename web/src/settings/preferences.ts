import { menuItemsSchema, inMenuOrder, type MenuItem } from "@life-tracker/shared";

// Owner preferences (SET-01). Stored in this browser only, so Settings needs no API call and works in demo mode.
export type Theme = "light" | "dark" | "system";
export interface Preferences {
  theme: Theme;
  timeZone: string;
  /** The three items a person put in the main menu, or null when they never chose (the default menu is used). Also saved to the account. */
  menuItems: MenuItem[] | null;
}

/** Cloudflare Access's own sign-out, which is still the outer door on production and on local builds until the cutover (docs/multi-person-plan.md step 6). */
export const ACCESS_SIGN_OUT_URL = "/cdn-cgi/access/logout";
/**
 * Where Sign out goes after the app's own session has ended. On staging the Access application lets everyone through (a Bypass rule), so
 * there is no Access session to end and the login page is the right place to land. Production keeps the Access sign-out until its own
 * cutover; that Release changes this one line to "/login" for production too.
 */
export const signOutUrl = (environment: "production" | "staging" | "local"): string => (environment === "staging" ? "/login" : ACCESS_SIGN_OUT_URL);
const KEY = "life-tracker.preferences";

export function detectTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function timeZones(current: string): string[] {
  let zones: string[];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    zones = [];
  }
  return zones.includes(current) ? zones : [current, ...zones];
}

export function defaults(): Preferences {
  return { theme: "system", timeZone: detectTimeZone(), menuItems: null };
}

export function loadPreferences(): Preferences {
  const base = defaults();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Preferences> | null;
    if (!raw) return base;
    return {
      theme: raw.theme === "light" || raw.theme === "dark" || raw.theme === "system" ? raw.theme : base.theme,
      timeZone: typeof raw.timeZone === "string" && raw.timeZone ? raw.timeZone : base.timeZone,
      menuItems: parseMenuItems(raw.menuItems),
    };
  } catch {
    return base;
  }
}

/** A saved menu choice that is not exactly three different known items counts as no choice. */
function parseMenuItems(value: unknown): MenuItem[] | null {
  const parsed = menuItemsSchema.safeParse(value);
  return parsed.success ? inMenuOrder(parsed.data) : null;
}

const listeners = new Set<() => void>();
let version = 0;

/** For useSyncExternalStore: the menu draws again when the choice changes on this device or arrives from the account. */
export function subscribePreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const preferencesVersion = (): number => version;

export function savePreferences(prefs: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Storage blocked: the choice still applies for this visit.
  }
  version += 1;
  listeners.forEach((listener) => listener());
}

/** "system" removes the override so the prefers-color-scheme rule in index.css decides. */
export function applyTheme(theme: Theme): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
}
