import { useCallback, useEffect, useState, type FormEvent } from "react";
import { deletionMessage, inviteMessage, INVITE_OPEN_DAYS, type AdminAccessRequest, type AdminInvite, type AdminPeopleResponse, type AdminPerson } from "@life-tracker/shared";
import { ApiError } from "../api/client";
import { useApi } from "../api/ApiContext";
import { Button } from "../ui/Button";
import { FailureText } from "../ui/FailureText";
import { Presence } from "../ui/Presence";
import { Skeleton } from "../ui/Skeleton";
import { Page } from "../pages/Page";
import { loadPreferences } from "./preferences";

const card = "rounded-xl border border-line bg-card p-4";
const heading = "mb-3 text-sm font-bold text-ink";

/** A date and time in the person's own time zone setting, for example "Dec 2, 2026, 8:30 AM". */
function when(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: loadPreferences().timeZone }).format(new Date(iso));
}
const day = (iso: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: loadPreferences().timeZone }).format(new Date(iso));

type Load = { status: "loading" } | { status: "ready"; data: AdminPeopleResponse } | { status: "not_found" } | { status: "failed" };

/**
 * The Admin page (SET-08): who uses the app, invite someone, remove or restore access. Only an admin gets anything here: for anyone
 * else the server answers "not found" and so does this page. It never shows another person's own data, only their email, role,
 * status and sign-in times. `siteAddress` is a prop so a test can fix the address in the message that is copied.
 */
export function AdminPage({ siteAddress = window.location.origin }: { siteAddress?: string } = {}) {
  const api = useApi();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [requests, setRequests] = useState<AdminAccessRequest[]>([]);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [toCopy, setToCopy] = useState<{ email: string; text: string } | null>(null);
  // Deleting a person's data asks for their email to be typed first (AC-SET-08.5). Only one person is being confirmed at a time.
  const [confirming, setConfirming] = useState<number | null>(null);
  const [typed, setTyped] = useState("");

  const refresh = useCallback(async () => {
    try {
      const data = await api.listPeople();
      setLoad({ status: "ready", data });
      setRequests((await api.listAccessRequests().catch(() => ({ requests: [] }))).requests);
    } catch (error) {
      setLoad(error instanceof ApiError && error.status === 404 ? { status: "not_found" } : { status: "failed" });
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function invite(address: string) {
    setBusy(`invite:${address}`);
    setMessage(null);
    setProblem(null);
    try {
      const result = await api.invitePerson(address);
      if (result.status === "invited") {
        setToCopy({ email: result.invite.email, text: inviteMessage(siteAddress, result.invite.email, INVITE_OPEN_DAYS) });
        setMessage(`Invited ${result.invite.email}. Copy the message below and send it to them yourself.`);
        setEmail("");
        await refresh();
      } else if (result.status === "already_a_person") {
        setProblem("That email already has an account. Restore its access from the list below if it was removed.");
      } else {
        setProblem("That does not look like an email address.");
      }
    } catch {
      setProblem("The invitation could not be saved. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function decide(request: AdminAccessRequest, decision: "approve" | "decline") {
    setBusy(`${decision}:${request.id}`);
    setMessage(null);
    setProblem(null);
    try {
      const result = await api.decideAccessRequest(request.id, decision);
      if (result.status === "not_found") setProblem("That request is already gone.");
      else if (result.status === "already_a_person") setMessage(`${request.email} already has an account, so the request was removed.`);
      else if (decision === "approve") {
        setToCopy({ email: request.email, text: inviteMessage(siteAddress, request.email, INVITE_OPEN_DAYS) });
        setMessage(`Approved ${request.email}. They are invited. Copy the message below and send it to them yourself.`);
      } else setMessage(`Declined. The request from ${request.email} was deleted.`);
      await refresh();
    } catch {
      setProblem("That answer could not be saved. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function cancelInvite(item: AdminInvite) {
    setBusy(`cancel:${item.id}`);
    setMessage(null);
    setProblem(null);
    try {
      const result = await api.cancelInvite(item.id);
      if (result.status === "cancelled") setMessage(`The invitation for ${item.email} was cancelled.`);
      else setProblem(`The invitation for ${item.email} is no longer waiting. They may have signed in already.`);
      await refresh();
    } catch {
      setProblem("That could not be cancelled. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function change(person: AdminPerson, action: "remove" | "restore") {
    setBusy(`${action}:${person.id}`);
    setMessage(null);
    setProblem(null);
    try {
      const result = await (action === "remove" ? api.removeAccess(person.id) : api.restoreAccess(person.id));
      if (result.status === "changed") {
        setMessage(action === "remove" ? `${person.email} can no longer sign in. Their data is kept, and you can restore access any time.` : `${person.email} can sign in again.`);
        await refresh();
      } else {
        setProblem(result.status === "cannot_remove_admin" ? "An admin cannot be removed." : "That person was not found.");
      }
    } catch {
      setProblem("That change could not be saved. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteData(person: AdminPerson) {
    setBusy(`delete:${person.id}`);
    setMessage(null);
    setProblem(null);
    try {
      const result = await api.deletePersonData(person.id, typed);
      if (result.status === "deleted") {
        setToCopy({ email: person.email, text: deletionMessage(day(new Date().toISOString())) });
        setMessage(`Deleted ${person.email}'s data and account. This cannot be undone. Copy the message below and tell them yourself.`);
        setConfirming(null);
        setTyped("");
        await refresh();
      } else if (result.status === "cannot_delete_admin") {
        setProblem("An admin's data cannot be deleted.");
      } else if (result.status === "confirmation_mismatch") {
        setProblem("The email you typed does not match. Nothing was deleted.");
      } else {
        setProblem("That person was not found.");
      }
    } catch {
      setProblem("The data could not be deleted. Nothing is lost: try again.");
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (!toCopy) return;
    try {
      await navigator.clipboard.writeText(toCopy.text);
      setMessage("Message copied.");
    } catch {
      setMessage("Select the message and copy it.");
    }
  }

  if (load.status === "not_found") {
    // The same words as any page that is not there, and nothing about what would have been here.
    return (
      <Page title="Not found">
        <p>There is nothing at this address.</p>
      </Page>
    );
  }

  return (
    <Page title="Admin">
      <div className="grid gap-4 text-ink">
        <Presence>
          {message ? <p role="status" className="rounded-xl bg-g100 px-4 py-3 text-sm text-g900">{message}</p> : null}
        </Presence>
        <Presence>{problem ? <p role="alert" className="rounded-xl border border-ink bg-sunk px-4 py-3 text-sm text-ink">{problem}</p> : null}</Presence>

        <section className={card} aria-labelledby="admin-invite">
          <h2 id="admin-invite" className={heading}>Invite someone</h2>
          <form
            noValidate
            className="grid gap-3"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              void invite(email);
            }}
          >
            <label className="grid gap-1 text-sm text-muted">
              Their Google email
              <input
                type="email"
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-bg p-2.5 text-ink"
                required
              />
            </label>
            <p className="text-sm text-muted">The invite works once and stays open for {INVITE_OPEN_DAYS} days. The app sends them nothing: you send them the message.</p>
            <Button type="submit" busy={busy?.startsWith("invite:") && busy === `invite:${email}`} disabled={email.trim() === ""}>
              Invite
            </Button>
          </form>
        </section>

        {toCopy && (
          <section className={card} aria-labelledby="admin-message">
            <h2 id="admin-message" className={heading}>Message to send</h2>
            <div className="grid gap-2">
              <label htmlFor="invite-message" className="text-sm text-muted">Message to send to {toCopy.email}</label>
              <textarea id="invite-message" readOnly rows={4} value={toCopy.text} className="w-full rounded-lg border border-line bg-bg p-2.5 text-ink" />
              <Button variant="ghost" onClick={() => void copy()}>Copy message</Button>
            </div>
          </section>
        )}

        {load.status === "loading" && <Skeleton lines={4} />}
        {load.status === "failed" && (
          <div className={card}>
            <p role="alert">
              <FailureText fallback="The list of people could not be loaded." />
            </p>
            <Button className="mt-3" variant="ghost" onClick={() => void refresh()}>Try again</Button>
          </div>
        )}

        {load.status === "ready" && (
          <>
            <section className={card} aria-labelledby="admin-requests">
              <h2 id="admin-requests" className={heading}>
                Requests for access{requests.length > 0 ? <span className="ml-2 rounded-full bg-g100 px-2 py-0.5 text-xs text-g900">{requests.length} waiting</span> : null}
              </h2>
              {requests.length === 0 ? (
                <p className="text-sm text-muted">No requests waiting. A request is deleted after 30 days.</p>
              ) : (
                <ul className="grid gap-3">
                  {requests.map((item) => (
                    <li key={item.id} className="rounded-lg border border-line p-3">
                      <p className="break-words font-bold text-ink">{item.email}</p>
                      <p className="mt-1 text-sm text-muted">Asked on {day(item.createdAt)}</p>
                      {item.message !== "" && <p className="mt-1 break-words text-sm">{item.message}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button busy={busy === `approve:${item.id}`} onClick={() => void decide(item, "approve")} aria-label={`Approve the request from ${item.email}`}>Approve</Button>
                        <Button variant="ghost" busy={busy === `decline:${item.id}`} onClick={() => void decide(item, "decline")} aria-label={`Decline the request from ${item.email}`}>Decline</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={card} aria-labelledby="admin-people">
              <h2 id="admin-people" className={heading}>People</h2>
              <p className="mb-3 text-sm text-muted">Removing access blocks a person on their very next request and keeps their data. You can restore it any time. Deleting data is permanent.</p>
              <ul className="grid gap-3">
                {load.data.people.map((person) => (
                  <li key={person.id} className="rounded-lg border border-line p-3">
                    <p className="break-words font-bold text-ink">{person.email}</p>
                    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                      <dt className="text-muted">Role</dt>
                      <dd>{person.role === "admin" ? "Admin" : "User"}</dd>
                      <dt className="text-muted">Status</dt>
                      <dd>{person.status === "active" ? "Active" : "Access removed"}</dd>
                      <dt className="text-muted">Joined</dt>
                      <dd>{day(person.joinedAt)}</dd>
                      <dt className="text-muted">Last signed in</dt>
                      <dd>{person.lastLoginAt ? when(person.lastLoginAt) : "Never"}</dd>
                    </dl>
                    {person.role !== "admin" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {person.status === "active" ? (
                          <Button variant="ghost" busy={busy === `remove:${person.id}`} onClick={() => void change(person, "remove")} aria-label={`Remove access for ${person.email}`}>
                            Remove access
                          </Button>
                        ) : (
                          <Button variant="ghost" busy={busy === `restore:${person.id}`} onClick={() => void change(person, "restore")} aria-label={`Restore access for ${person.email}`}>
                            Restore access
                          </Button>
                        )}
                        <Button variant="ghost" onClick={() => { setConfirming(confirming === person.id ? null : person.id); setTyped(""); }} aria-expanded={confirming === person.id} aria-label={`Delete data for ${person.email}`}>
                          Delete data
                        </Button>
                      </div>
                    )}
                    {person.role !== "admin" && confirming === person.id && (
                      <form
                        noValidate
                        className="mt-3 grid gap-3 rounded-lg border border-ink bg-sunk p-3"
                        aria-label={`Confirm deleting the data of ${person.email}`}
                        onSubmit={(event: FormEvent) => {
                          event.preventDefault();
                          void deleteData(person);
                        }}
                      >
                        <p className="text-sm text-ink">
                          This permanently deletes everything {person.email} has saved, their documents and their account. It cannot be undone. To keep their data and only stop them signing in, use Remove access instead.
                        </p>
                        <label className="grid gap-1 text-sm text-muted">
                          Type {person.email} to confirm
                          <input
                            type="email"
                            autoComplete="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                            className="min-h-11 w-full rounded-lg border border-line bg-bg p-2.5 text-ink"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button type="submit" busy={busy === `delete:${person.id}`} disabled={typed.trim().toLowerCase() !== person.email}>
                            Delete data permanently
                          </Button>
                          <Button variant="ghost" onClick={() => { setConfirming(null); setTyped(""); }}>Cancel</Button>
                        </div>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section className={card} aria-labelledby="admin-invites">
              <h2 id="admin-invites" className={heading}>Invitations</h2>
              {load.data.invites.length === 0 ? (
                <p className="text-sm text-muted">No invitations waiting.</p>
              ) : (
                <ul className="grid gap-3">
                  {load.data.invites.map((item: AdminInvite) => (
                    <li key={item.id} className="rounded-lg border border-line p-3">
                      <p className="break-words font-bold text-ink">{item.email}</p>
                      <p className="mt-1 text-sm">{item.state === "open" ? `Invited. Open until ${day(item.expiresAt)}.` : `Expired on ${day(item.expiresAt)}.`}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button variant="ghost" busy={busy === `invite:${item.email}`} onClick={() => void invite(item.email)} aria-label={`${item.state === "open" ? "Renew invite" : "Invite again"} for ${item.email}`}>
                          {item.state === "open" ? "Renew invite" : "Invite again"}
                        </Button>
                        <Button variant="ghost" busy={busy === `cancel:${item.id}`} onClick={() => void cancelInvite(item)} aria-label={`Cancel invite for ${item.email}`}>
                          Cancel invite
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </Page>
  );
}
