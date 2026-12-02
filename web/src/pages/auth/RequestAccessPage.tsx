import { useEffect, useRef, useState, type FormEvent } from "react";
import { ACCESS_MESSAGE_MAX, type AccessForm } from "@life-tracker/shared";
import { useApi } from "../../api/ApiContext";
import { Button } from "../../ui/Button";
import { AuthLayout, SIGN_IN_PATH, buttonLink } from "./AuthLayout";

const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
interface TurnstileApi {
  render(element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void }): string;
  reset(id?: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Draws Cloudflare's bot check and reports its answer. Loads Cloudflare's script only on this page (the page's security policy allows it only here). */
function BotCheck({ siteKey, onToken, resetKey }: { siteKey: string; onToken: (token: string) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      if (cancelled || !box.current || !window.turnstile || widget.current !== undefined) return;
      widget.current = window.turnstile.render(box.current, { sitekey: siteKey, callback: onToken, "expired-callback": () => onToken(""), "error-callback": () => onToken("") });
    };
    if (window.turnstile) draw();
    else {
      let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT}"]`);
      if (!script) {
        script = document.createElement("script");
        script.src = TURNSTILE_SCRIPT;
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener("load", draw);
    }
    return () => {
      cancelled = true;
    };
  }, [siteKey, onToken]);
  useEffect(() => {
    if (resetKey > 0 && widget.current !== undefined) window.turnstile?.reset(widget.current);
  }, [resetKey]);
  return <div ref={box} role="group" aria-label="Bot check" />;
}

type Load = { status: "loading" } | { status: "ready"; form: AccessForm } | { status: "failed" };
type Outcome = "received" | "full" | "bot_check_failed" | "unavailable" | "invalid" | "failed" | null;

/**
 * Ask for access (SET-05). For someone who was sent the link but is not invited. It asks for an email and an optional short message, nothing
 * else, and shows no app data. After sending it says the same thing whether or not the email already has access or a request (AC-SET-05.3).
 * It is outside the app, like the login page.
 */
export function RequestAccessPage() {
  const api = useApi();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [resets, setResets] = useState(0);

  useEffect(() => {
    let live = true;
    api.getAccessForm().then(
      (form) => live && setLoad({ status: "ready", form }),
      () => live && setLoad({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [api]);

  const needsCheck = load.status === "ready" && load.form.siteKey !== null;

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setOutcome(null);
    try {
      const result = await api.requestAccess({ email, message, token });
      setOutcome(result.status);
      if (result.status === "received") {
        setEmail("");
        setMessage("");
      } else {
        setToken("");
        setResets((n) => n + 1); // a bot check answer works once
      }
    } catch {
      setOutcome("failed");
    } finally {
      setBusy(false);
    }
  }

  const problems: Record<string, string> = {
    full: "The owner cannot take more requests right now. Please try again later.",
    bot_check_failed: "The check that you are a person did not pass. Try again.",
    unavailable: "Requests are not open right now.",
    invalid: "Check the email address and try again. The message can be up to 200 characters.",
    failed: "The request could not be sent. Try again.",
  };

  return (
    <AuthLayout title="Request access">
      <h1 className="text-2xl font-bold">Request access</h1>
      {outcome === "received" ? (
        <p className="mt-3" role="status">
          Thank you. If the owner approves, they will let you know. Nothing more will happen on this page.
        </p>
      ) : load.status === "loading" ? (
        <p className="mt-3 text-sm text-muted">Loading…</p>
      ) : load.status === "failed" || !load.form.available ? (
        <p className="mt-3" role="status">Requests are not open right now.</p>
      ) : (
        <form noValidate className="mt-3 grid gap-4" onSubmit={(event) => void send(event)}>
          <p className="text-sm text-muted">Access is by invitation. Leave your email and the owner will see your request. The app sends you nothing.</p>
          <label className="grid gap-1 text-sm text-muted">
            Your email
            <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="min-h-11 w-full rounded-lg border border-line bg-bg p-2.5 text-ink" />
          </label>
          <label className="grid gap-1 text-sm text-muted">
            Message (optional)
            <textarea rows={3} maxLength={ACCESS_MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-lg border border-line bg-bg p-2.5 text-ink" />
            <span className="text-xs">{message.length} of {ACCESS_MESSAGE_MAX} characters</span>
          </label>
          {needsCheck && load.status === "ready" && <BotCheck siteKey={load.form.siteKey!} onToken={setToken} resetKey={resets} />}
          {outcome && <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-sm text-ink">{problems[outcome]}</p>}
          <Button type="submit" busy={busy} disabled={email.trim() === "" || (needsCheck && token === "")}>
            Send request
          </Button>
        </form>
      )}
      <a href={SIGN_IN_PATH} className={`${buttonLink} mt-6`}>
        Sign in with Google
      </a>
    </AuthLayout>
  );
}
