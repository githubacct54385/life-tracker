import { Link, Outlet, useLocation } from "react-router";
import { APP_NAME } from "@life-tracker/shared";
import { COMPACT_NAV, DEMO_NAV, GROCERIES_PATH, WIDE_NAV, isActive, type Destination, type NavKind } from "./destinations";
import { useWaking } from "../api/wakeStatus";
import { useDemoMode } from "../ui/demoNote";
import { OfflineNotice } from "../pwa/OfflineNotice";
import { useOnline } from "../pwa/useOnline";
import { useNavKind } from "./useNavKind";
import { Icon } from "../ui/Icon";
import { EnvironmentStrip } from "./EnvironmentStrip";
import { AvailabilityBanner } from "./AvailabilityBanner";

const itemClass: Record<NavKind, (active: boolean) => string> = {
  tabs: (a) => `flex flex-1 flex-col items-center gap-1 py-2 text-[11px] ${a ? "font-bold text-gtext" : "text-muted"}`,
  rail: (a) =>
    `flex w-[68px] flex-col items-center gap-[3px] rounded-xl py-2 text-[11px] ${a ? "bg-g100 font-bold text-gtext" : "text-muted"}`,
  sidebar: (a) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${a ? "bg-g100 font-bold text-gtext" : "text-muted"}`,
};

const containerClass: Record<NavKind, string> = {
  tabs: "fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)]",
  rail: "sticky top-0 flex h-dvh w-[84px] flex-none flex-col items-center gap-1.5 border-r border-line bg-card py-4",
  sidebar: "sticky top-0 flex h-dvh w-60 flex-none flex-col gap-1 border-r border-line bg-card p-4",
};

function Nav({ kind, items }: { kind: NavKind; items: Destination[] }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" data-nav={kind} className={containerClass[kind]}>
      {kind === "sidebar" && <p className="mb-3 px-3 text-base font-bold text-g900">{APP_NAME}</p>}
      {items.map((dest) => {
        const active = isActive(dest, pathname, kind);
        return (
          <Link
            key={dest.path}
            to={dest.path}
            className={itemClass[kind](active)}
            aria-current={active ? "page" : undefined}
          >
            <Icon name={dest.icon} className={kind === "tabs" ? "size-[22px]" : "size-[22px]"} />
            {dest.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const kind = useNavKind();
  const online = useOnline();
  const waking = useWaking();
  const demo = useDemoMode();
  return (
    <>
      <EnvironmentStrip />
      <div className={`min-h-dvh bg-bg text-ink ${kind === "tabs" ? "" : "flex"}`}>
        <Nav kind={kind} items={demo ? DEMO_NAV : kind === "sidebar" ? WIDE_NAV : COMPACT_NAV} />
        <main className={`min-w-0 flex-1 p-5 ${kind === "tabs" ? "pb-24" : ""}`}>
          {waking && online && (
            <p role="status" className="mx-auto mb-4 max-w-3xl rounded-xl bg-g100 px-4 py-3 text-sm text-g900">
              Waking up the database. This can take a few seconds…
            </p>
          )}
          {online && <AvailabilityBanner />}
          {online || pathname === GROCERIES_PATH ? <div key={pathname} className="lt-page"><Outlet /></div> : <OfflineNotice />}
        </main>
      </div>
    </>
  );
}
