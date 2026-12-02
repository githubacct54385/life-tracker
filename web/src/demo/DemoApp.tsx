import { useMemo } from "react";
import { BrowserRouter } from "react-router";
import { App } from "../App";
import { ApiProvider } from "../api/ApiContext";
import { GroceryStoreProvider } from "../groceries/GroceryStoreContext";
import { memoryStore } from "../groceries/offlineStore";
import { DemoModeProvider, DemoNote } from "../ui/demoNote";
import { createDemoApi } from "./demoApi";

export const DEMO_PATH = "/demo";

export function isDemoPath(pathname: string): boolean {
  return pathname === DEMO_PATH || pathname.startsWith(`${DEMO_PATH}/`);
}

/**
 * The public demo (DEM-01, SET-10). It is the real app's Home, Giving, Health and Car screens on made-up data dated from today, served under
 * /demo, and read-only: every save, change or delete button shows a note and changes nothing. It runs against `demoApi`, never the network
 * (hard rule 7). The ribbon says so on every screen.
 */
export function DemoApp() {
  const api = useMemo(() => createDemoApi({ readOnly: true, rolling: true }), []);
  // Nothing is ever written to this device in the demo.
  const groceryStore = useMemo(() => memoryStore(), []);
  return (
    <DemoModeProvider value={true}>
      <ApiProvider api={api}>
        <GroceryStoreProvider store={groceryStore}>
          <BrowserRouter basename={DEMO_PATH}>
            <div role="status" style={{ background: "#2F6B4F", color: "#fff", padding: "8px 16px", textAlign: "center", fontWeight: 600 }}>
              Demo, fake data. Nothing here can be changed.{" "}
              <a href="/request-access" style={{ color: "#fff", textDecoration: "underline" }}>
                Request access
              </a>
            </div>
            <DemoNote />
            <App />
          </BrowserRouter>
        </GroceryStoreProvider>
      </ApiProvider>
    </DemoModeProvider>
  );
}
