import { z } from "zod";

// The main menu (the phone tab bar, the tablet rail and the desktop sidebar) is Home, then the items a person chose, then More (ADR-0033).
// Home and More are fixed. Of these five items a person picks exactly three for the menu, and the others are found under More.

/** The items a person can place in the menu, in the order the menu shows them. */
export const MENU_ITEMS = ["giving", "groceries", "car", "homework", "passes"] as const;
export type MenuItem = (typeof MENU_ITEMS)[number];

/** How many of them sit in the menu (the menu is Home, these, and More). */
export const MENU_ITEM_COUNT = 3;

/** What a person with no saved choice gets. */
export const DEFAULT_MENU_ITEMS: readonly MenuItem[] = ["giving", "groceries", "car"];

export const menuItemsSchema = z
  .array(z.enum(MENU_ITEMS))
  .length(MENU_ITEM_COUNT)
  .refine((items) => new Set(items).size === items.length, "Pick each item at most once.");

/** The chosen items in menu order, whatever order they were sent in. */
export function inMenuOrder(items: readonly MenuItem[]): MenuItem[] {
  return MENU_ITEMS.filter((item) => items.includes(item));
}
