import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router";
import { useApi } from "../../api/ApiContext";
import { AppShell } from "../../nav/AppShell";
import { Skeleton } from "../../ui/Skeleton";
import { HomePage } from "./HomePage";

type Who = "checking" | "signed-in" | "signed-out";

/**
 * The frame every app page sits in, with one extra job (SET-10, AC-SET-10.4): when it first opens it asks once whether anyone is signed in.
 * A visitor at the main address gets the public homepage instead of the frame; a visitor at any other app page is sent to the login page (a
 * page with no data of its own, such as Car, would otherwise show an empty frame). Other pages show the frame at once and do not wait for the
 * answer. If the check itself fails (the server is down, or there is no signal) it shows the app, which says what is wrong, rather than a
 * homepage that would look like the person was signed out. The frame stays mounted as the person moves between pages, because this is the
 * layout route, not a page.
 */
export function ShellGate() {
  const api = useApi();
  const { pathname } = useLocation();
  const [who, setWho] = useState<Who>("checking");
  useEffect(() => {
    if (who !== "checking") return;
    let live = true;
    api.checkSignedIn().then(
      (signedIn) => live && setWho(signedIn ? "signed-in" : "signed-out"),
      () => live && setWho("signed-in"),
    );
    return () => {
      live = false;
    };
  }, [api, who]);
  if (who === "signed-out") return pathname === "/" ? <HomePage /> : <Navigate to="/login" replace />;
  if (who === "checking" && pathname === "/") {
    return (
      <main className="mx-auto max-w-md bg-bg p-5" aria-busy="true">
        <Skeleton lines={3} />
      </main>
    );
  }
  return <AppShell />;
}
