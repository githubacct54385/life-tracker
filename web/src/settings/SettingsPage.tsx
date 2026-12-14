import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { DATA_DELETED_PATH, DEFAULT_MENU_ITEMS, MENU_ITEMS, MENU_ITEM_COUNT, inMenuOrder, type MenuItem, type PersonRole } from "@life-tracker/shared";
import { Link } from "react-router";
import { useApi } from "../api/ApiContext";
import { useGroceryStore } from "../groceries/GroceryStoreContext";
import { clearGroceryDevice } from "../groceries/offlineStore";
import { Page } from "../pages/Page";
import { MENU_DESTINATIONS } from "../nav/destinations";
import { Button } from "../ui/Button";
import { BUILD, versionText, type BuildInfo } from "../version";
import {
  signOutUrl,
  applyTheme,
  loadPreferences,
  preferencesVersion,
  savePreferences,
  subscribePreferences,
  timeZones,
  type Preferences,
  type Theme,
} from "./preferences";

const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const card = "rounded-xl border border-line bg-card p-4";
const heading = "mb-3 text-sm font-bold text-ink";
const select = "min-h-11 w-full rounded-lg border border-line bg-bg p-2.5 text-ink";

/** The signed-in person's role and own address, or undefined while they are not known or if asking fails. The server decides every real permission: this only decides what to show. */
function useMe(): { role: PersonRole; email: string } | undefined {
  const api = useApi();
  const [me, setMe] = useState<{ role: PersonRole; email: string }>();
  useEffect(() => {
    let current = true;
    api
      .getMe()
      .then((answer) => current && setMe({ role: answer.role, email: answer.email }))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api]);
  return me;
}

/** The Admin entry, shown only to an admin (SET-08). */
function AdminEntry({ role }: { role: PersonRole | undefined }) {
  const api = useApi();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (role !== "admin") return;
    let live = true;
    api.listAccessRequests().then((r) => live && setWaiting(r.requests.length), () => undefined);
    return () => {
      live = false;
    };
  }, [api, role]);
  if (role !== "admin") return null;
  return (
    <section className={card} aria-labelledby="set-admin">
      <h2 id="set-admin" className={heading}>Admin</h2>
      <p className="mb-3 text-sm text-muted">Invite people, see who uses the app, and remove or restore their access.</p>
      <Link to="/settings/admin" className="block rounded-lg border border-line px-4 py-2.5 text-center font-bold text-ink">
        Open Admin
      </Link>
      {waiting > 0 && <p className="mt-3 text-center text-sm font-bold text-g900">{waiting} {waiting === 1 ? "request" : "requests"} for access waiting</p>}
    </section>
  );
}

/**
 * "Delete my data" (SET-09): for a person who is not an admin. They type the Google email they sign in with, the server checks it, and
 * everything they saved, their documents and their account are deleted for good. The grocery list kept on this phone goes too, and the
 * person ends on the "Data deleted" page with the date. An admin never sees this (an admin leaves only by the owner changing the database).
 */
function DeleteMyData({ navigate }: { navigate: (url: string) => void }) {
  const api = useApi();
  const groceries = useGroceryStore();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.deleteMyData(typed);
      if (result.status === "deleted") {
        await clearGroceryDevice(groceries).catch(() => undefined); // the list kept on this phone goes with the rest (ADR-0027, AC-GRO-02.5)
        navigate(`${DATA_DELETED_PATH}?on=${result.on}`);
        return;
      }
      setProblem(result.status === "cannot_delete_admin" ? "An admin's data cannot be deleted here." : "That is not the email of this account. Nothing was deleted.");
    } catch {
      setProblem("Your data could not be deleted. Nothing is lost: try again.");
    }
    setBusy(false);
  }

  return (
    <>
      <Button variant="ghost" aria-expanded={open} onClick={() => { setOpen(!open); setTyped(""); setProblem(null); }}>
        Delete my data
      </Button>
      {open && (
        <form
          noValidate
          aria-label="Confirm deleting all my data"
          className="grid gap-3 rounded-lg border border-ink bg-sunk p-3"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void remove();
          }}
        >
          <p className="text-sm text-ink">
            This permanently deletes everything you have saved, your documents and your account, and signs you out. It cannot be undone. Deleted data stays in backups until the restore window ends. <Link to="/privacy" className="font-bold underline">Read the privacy note</Link>.
          </p>
          <label className="grid gap-1 text-sm text-muted">
            Type your Google email to confirm
            <input type="email" autoComplete="off" autoCapitalize="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-bg p-2.5 text-ink" />
          </label>
          {problem && <p role="alert" className="text-sm text-ink">{problem}</p>}
          <Button type="submit" busy={busy} disabled={typed.trim() === ""}>
            Delete my data permanently
          </Button>
        </form>
      )}
    </>
  );
}

const ENVIRONMENT_NAME = { production: "Production", staging: "Staging", local: "Local" } as const;

/** `navigate` and `build` are props only so a test can see where sign out goes and try each environment. */
export function SettingsPage({ navigate = (url: string) => window.location.assign(url), build = BUILD }: { navigate?: (url: string) => void; build?: BuildInfo } = {}) {
  const groceries = useGroceryStore();
  const api = useApi();
  const [prefs, setPrefs] = useState<Preferences>(loadPreferences);
  const me = useMe();
  const role = me?.role;
  const [syncProblem, setSyncProblem] = useState(false);

  function update(patch: Partial<Preferences>) {
    const next = { ...loadPreferences(), ...patch };
    setPrefs(next);
    savePreferences(next);
    if (patch.theme) applyTheme(patch.theme);
    // The time zone also goes to the person's account, so they follow them to other devices (SET-08). The theme stays on this device.
    if (patch.timeZone !== undefined) {
      setSyncProblem(false);
      api.saveSettings({ timeZone: patch.timeZone }).catch(() => setSyncProblem(true));
    }
    // The menu choice goes to the account too, so the same menu shows on every device (ADR-0033, AC-SET-08.11).
    if (patch.menuItems) {
      setSyncProblem(false);
      api.saveSettings({ menuItems: patch.menuItems }).catch(() => setSyncProblem(true));
    }
  }

  // The menu holds three of the five items. A person unticks one (leaving two) and ticks another, and the choice is saved once it is three again.
  // The saved choice is read each time, so one that arrives from the account while this page is open shows at once.
  useSyncExternalStore(subscribePreferences, preferencesVersion);
  const saved = inMenuOrder(loadPreferences().menuItems ?? DEFAULT_MENU_ITEMS);
  const [draftMenu, setDraftMenu] = useState<MenuItem[] | null>(null);
  const inMenu = draftMenu ?? saved;
  const toggleMenuItem = (item: MenuItem) => {
    const next = inMenu.includes(item) ? inMenu.filter((other) => other !== item) : [...inMenu, item];
    if (next.length === MENU_ITEM_COUNT) {
      setDraftMenu(null);
      update({ menuItems: inMenuOrder(next) });
    } else {
      setDraftMenu(next);
    }
  };

  return (
    <Page title="Settings">
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card} aria-labelledby="set-appearance">
          <h2 id="set-appearance" className={heading}>Appearance</h2>
          <div role="radiogroup" aria-label="Theme" className="flex rounded-lg bg-sunk p-1">
            {THEMES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={prefs.theme === t.value}
                onClick={() => update({ theme: t.value })}
                className={`min-h-11 flex-1 rounded-md px-3 py-2 text-sm ${prefs.theme === t.value ? "bg-card font-bold text-gtext shadow-sm" : "text-muted"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </section>

        <section className={card} aria-labelledby="set-prefs">
          <h2 id="set-prefs" className={heading}>Preferences</h2>
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm text-muted">
              Time zone
              <select className={select} value={prefs.timeZone} onChange={(e) => update({ timeZone: e.target.value })} aria-describedby="tz-help">
                {timeZones(prefs.timeZone).map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </select>
            </label>
            <p id="tz-help" className="-mt-2 text-sm text-muted">
              Decides which day a new reading is saved on, and what &ldquo;today&rdquo; means, wherever you are.
            </p>
            <p className="text-sm text-muted">The time zone is saved to your account, so it follows you to your other devices. The theme stays on this device.</p>
            {syncProblem && <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-sm text-ink">This is saved on this device, but it could not be saved to your account. Change it again to try once more.</p>}
          </div>
        </section>

        <section className={card} aria-labelledby="set-menu">
          <h2 id="set-menu" className={heading}>Menu</h2>
          <fieldset aria-describedby="menu-help">
            <legend className="sr-only">Items in the menu</legend>
            <p id="menu-help" className="mb-3 text-sm text-muted">
              The menu always has Home and More, and room for {MENU_ITEM_COUNT} more items. Tick the ones you want in the menu; the others are found under More. To swap one, untick it, then tick another. It is saved to your account, so you get the same menu on your other devices.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {MENU_ITEMS.map((item) => {
                const checked = inMenu.includes(item);
                const full = !checked && inMenu.length >= MENU_ITEM_COUNT;
                return (
                  <label key={item} className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 ${checked ? "border-g500 bg-sunk font-bold text-gtext" : "border-line text-ink"} ${full ? "opacity-60" : ""}`}>
                    <input type="checkbox" className="size-5" checked={checked} disabled={full} onChange={() => toggleMenuItem(item)} />
                    {MENU_DESTINATIONS[item].label}
                    <span className="ml-auto text-sm font-normal text-muted">{checked ? "In the menu" : "Under More"}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {inMenu.length < MENU_ITEM_COUNT && (
            <p role="status" className="mt-3 text-sm text-ink">
              Pick {MENU_ITEM_COUNT - inMenu.length} more for the menu. Until then the menu stays as it was.
            </p>
          )}
        </section>

        <AdminEntry role={role} />

        <section className={card} aria-labelledby="set-account">
          <h2 id="set-account" className={heading}>Account</h2>
          <p className="mb-3 break-words text-sm text-muted">
            {me ? (
              <>
                Signed in as <strong className="break-all font-bold text-ink">{me.email}</strong>
                {me.role === "admin" ? " (owner)" : ""}
              </>
            ) : (
              "Signed in."
            )}
          </p>
          <a
            href={signOutUrl(build.environment)}
            // The saved grocery list is deleted from this phone before signing out (ADR-0027, AC-GRO-02.5). Then the Google sign-in session
            // is ended (SET-07, AC-SET-07.3), and then the Cloudflare Access sign-out as before: Access is still the outer door until the cutover,
            // when this will go to the login page instead (docs/multi-person-plan.md step 6).
            onClick={(event) => {
              event.preventDefault();
              void clearGroceryDevice(groceries)
                .then(() => api.signOut())
                .catch(() => undefined)
                .finally(() => navigate(signOutUrl(build.environment)));
            }}
            className="block rounded-lg border border-line px-4 py-2.5 text-center font-bold text-ink">
            Sign out
          </a>
        </section>

        <section className={card} aria-labelledby="set-about">
          <h2 id="set-about" className={heading}>About</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Version</dt>
            <dd className="text-ink">{versionText(build)}</dd>
            <dt className="text-muted">Environment</dt>
            <dd className="text-ink">{ENVIRONMENT_NAME[build.environment]}</dd>
          </dl>
        </section>

        <section className={card} aria-labelledby="set-data">
          <h2 id="set-data" className={heading}>Your data</h2>
          <div className="grid gap-2">
            <button type="button" disabled className="rounded-lg border border-line px-4 py-2.5 text-muted opacity-60">
              Export all my data (coming later)
            </button>
            {role === "user" && <DeleteMyData navigate={navigate} />}
          </div>
        </section>
      </div>
    </Page>
  );
}
