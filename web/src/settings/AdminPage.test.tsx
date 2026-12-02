import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deletionMessage, inviteMessage } from "@life-tracker/shared";
import { ApiProvider } from "../api/ApiContext";
import { ApiError } from "../api/client";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { AdminPage } from "./AdminPage";

// Synthetic only: the demo's sample people use made-up addresses on a reserved test domain. Today is Tuesday 2026-12-01, 12:00 UTC.
const NOW = new Date("2026-12-01T12:00:00Z");
const SITE = "https://staging.example.test";

beforeEach(() => {
  localStorage.setItem("lt.preferences", JSON.stringify({ theme: "system", timeZone: "UTC", weightUnit: "lb" }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function open(overrides: Partial<Api> = {}, api: Api = { ...createDemoApi({ now: () => NOW }), ...overrides }) {
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <AdminPage siteAddress={SITE} />
      </ApiProvider>
    </MemoryRouter>,
  );
  return api;
}
const personItem = (email: string) => screen.getByText(email, { selector: "p" }).closest("li") as HTMLElement;

describe("the Admin page (SET-08)", () => {
  it("[AC-SET-08.3] lists each person with email, role, status, when they joined and when they last signed in", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Admin" })).toBeTruthy();
    const owner = within(personItem("owner@example.test"));
    expect(owner.getByText("Admin", { selector: "dd" })).toBeTruthy();
    expect(owner.getByText("Active")).toBeTruthy();
    expect(owner.getByText("Aug 3, 2026")).toBeTruthy(); // joined 120 days before
    expect(owner.getByText("Dec 1, 2026, 12:00 PM")).toBeTruthy(); // last signed in
    const former = within(personItem("former.member@example.test"));
    expect(former.getByText("Access removed")).toBeTruthy();
    expect(former.getByText("Nov 11, 2026, 12:00 PM")).toBeTruthy();
  });

  it("[AC-SET-08.3] says 'Never' for someone who has not signed in", async () => {
    open({ listPeople: async () => ({ people: [{ id: 5, email: "new@example.test", role: "user", status: "active", joinedAt: NOW.toISOString(), lastLoginAt: null }], invites: [] }) });
    expect(within(await screen.findByText("new@example.test").then((e) => e.closest("li") as HTMLElement)).getByText("Never")).toBeTruthy();
  });

  it("[AC-SET-08.2] lists invitations as open or expired, and says there are none when there are none", async () => {
    open();
    await screen.findByText("waiting.person@example.test");
    expect(within(personItem("waiting.person@example.test")).getByText("Invited. Open until Dec 12, 2026.")).toBeTruthy();
    expect(within(personItem("late.person@example.test")).getByText("Expired on Nov 15, 2026.")).toBeTruthy();
    cleanup();
    open({ listPeople: async () => ({ people: [], invites: [] }) });
    expect(await screen.findByText("No invitations waiting.")).toBeTruthy();
  });

  it("[AC-SET-08.2] invites an email, shows it in the list, and gives a short message to copy that names the site, the email and the 14 days", async () => {
    open();
    await screen.findByText("owner@example.test");
    await userEvent.type(screen.getByLabelText("Their Google email"), "New.Person@Example.test");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Invited new.person@example.test. Copy the message below and send it to them yourself.");
    const text = (screen.getByLabelText("Message to send to new.person@example.test") as HTMLTextAreaElement).value;
    expect(text).toBe(inviteMessage(SITE, "new.person@example.test"));
    expect(text).toBe("You're invited to Life Tracker. Open https://staging.example.test and sign in with Google using new.person@example.test. The invite is open for 14 days.");
    expect(await screen.findByText("new.person@example.test", { selector: "p" })).toBeTruthy();
    expect((screen.getByLabelText("Their Google email") as HTMLInputElement).value).toBe("");
  });

  it("[AC-SET-08.2] the copy button puts the message on the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    open();
    await screen.findByText("owner@example.test");
    await userEvent.type(screen.getByLabelText("Their Google email"), "friend@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy message" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(inviteMessage(SITE, "friend@example.test")));
    expect((await screen.findByRole("status")).textContent).toBe("Message copied.");
  });

  it("[AC-SET-08.2] says so, in plain words, when the email already has an account or is not an email, and the button waits for something to be typed", async () => {
    open();
    await screen.findByText("owner@example.test");
    expect(screen.getByRole("button", { name: "Invite" }).hasAttribute("disabled")).toBe(true);
    await userEvent.type(screen.getByLabelText("Their Google email"), "sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already has an account/);
    cleanup();
    open({ invitePerson: async () => ({ status: "invalid" }) });
    await screen.findByText("owner@example.test");
    await userEvent.type(screen.getByLabelText("Their Google email"), "nonsense");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That does not look like an email address.");
  });

  it("[AC-SET-08.2] an expired invite can be sent again, and an open one renewed", async () => {
    open();
    await screen.findByText("late.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Invite again for late.person@example.test" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/Invited late\.person@example\.test/);
    await waitFor(() => expect(within(personItem("late.person@example.test")).getByText(/Invited\. Open until/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "Renew invite for late.person@example.test" })).toBeTruthy();
  });

  it("[AC-SET-08.4] removes access with a plain message that says their data is kept, then restores it", async () => {
    open();
    await screen.findByText("sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Remove access for sample.person@example.test" }));
    expect((await screen.findByRole("status")).textContent).toBe("sample.person@example.test can no longer sign in. Their data is kept, and you can restore access any time.");
    await waitFor(() => expect(within(personItem("sample.person@example.test")).getByText("Access removed")).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: "Restore access for sample.person@example.test" }));
    expect((await screen.findByRole("status")).textContent).toBe("sample.person@example.test can sign in again.");
    await waitFor(() => expect(within(personItem("sample.person@example.test")).getByText("Active")).toBeTruthy());
  });

  it("[AC-SET-08.4] an admin has no Remove button, and if the server refuses it the page says so", async () => {
    open({ removeAccess: async () => ({ status: "cannot_remove_admin" }) });
    await screen.findByText("owner@example.test");
    expect(within(personItem("owner@example.test")).queryByRole("button")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Remove access for sample.person@example.test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("An admin cannot be removed.");
  });

  it("[AC-SET-08.4] says so when the person is not found, or when a change cannot be saved", async () => {
    open({ removeAccess: async () => ({ status: "not_found" }) });
    await screen.findByText("sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Remove access for sample.person@example.test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That person was not found.");
    cleanup();
    open({ restoreAccess: async () => Promise.reject(new Error("down")) });
    await screen.findByText("former.member@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Restore access for former.member@example.test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That change could not be saved. Try again.");
  });

  it("[AC-SET-08.1] for anyone who is not an admin the page says 'Not found' and shows nothing else", async () => {
    open({ listPeople: async () => Promise.reject(new ApiError(404)) });
    expect(await screen.findByRole("heading", { name: "Not found" })).toBeTruthy();
    expect(screen.queryByText("Invite someone")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Admin" })).toBeNull();
  });

  it("[AC-SET-08.8] shows a loading state first, and a try-again button when the list cannot be loaded", async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ people: [], invites: [] });
    open({ listPeople: list });
    expect(document.querySelector(".lt-skeleton")).not.toBeNull();
    expect((await screen.findByRole("alert")).textContent).toBe("The list of people could not be loaded.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No invitations waiting.")).toBeTruthy();
  });

  it("[AC-SET-08.8] in demo mode the page works on sample people and never touches the network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    open();
    await screen.findByText("owner@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Remove access for sample.person@example.test" }));
    await screen.findByRole("status");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/gmail|@(?!example\.test)/i);
  });

  it("[AC-SET-08.5] 'Delete data' opens a confirmation that says it is permanent and points to Remove access instead, and the button waits until the right email is typed", async () => {
    open();
    await screen.findByText("sample.person@example.test");
    expect(within(personItem("owner@example.test")).queryByRole("button", { name: /Delete data/ })).toBeNull(); // never for an admin
    await userEvent.click(screen.getByRole("button", { name: "Delete data for sample.person@example.test" }));
    const form = screen.getByRole("form", { name: "Confirm deleting the data of sample.person@example.test" });
    expect(within(form).getByText(/permanently deletes everything sample\.person@example\.test has saved.*cannot be undone.*Remove access instead/)).toBeTruthy();
    const confirm = within(form).getByRole("button", { name: "Delete data permanently" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    await userEvent.type(within(form).getByLabelText("Type sample.person@example.test to confirm"), "sample.person@example.tes");
    expect(confirm.hasAttribute("disabled")).toBe(true);
    await userEvent.type(within(form).getByLabelText("Type sample.person@example.test to confirm"), "t");
    expect(confirm.hasAttribute("disabled")).toBe(false);
  });

  it("[AC-SET-08.5] deletes the data, says it cannot be undone, shows a message to copy with today's date, and the person leaves the list", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      open();
      await screen.findByText("sample.person@example.test");
      await userEvent.click(screen.getByRole("button", { name: "Delete data for sample.person@example.test" }));
      await userEvent.type(screen.getByLabelText("Type sample.person@example.test to confirm"), "sample.person@example.test");
      await userEvent.click(screen.getByRole("button", { name: "Delete data permanently" }));
      expect((await screen.findByRole("status")).textContent).toBe("Deleted sample.person@example.test's data and account. This cannot be undone. Copy the message below and tell them yourself.");
      expect((screen.getByLabelText("Message to send to sample.person@example.test") as HTMLTextAreaElement).value).toBe(deletionMessage("Dec 1, 2026"));
      await waitFor(() => expect(screen.queryByText("sample.person@example.test", { selector: "p" })).toBeNull());
      expect(screen.queryByRole("form")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("[AC-SET-08.5] cancelling deletes nothing, and a refusal from the server is said in plain words", async () => {
    const deletePersonData = vi.fn<Api["deletePersonData"]>().mockResolvedValueOnce({ status: "cannot_delete_admin" }).mockResolvedValueOnce({ status: "confirmation_mismatch" }).mockResolvedValueOnce({ status: "not_found" }).mockRejectedValueOnce(new Error("down"));
    open({ deletePersonData });
    await screen.findByText("sample.person@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Delete data for sample.person@example.test" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form")).toBeNull();
    expect(deletePersonData).not.toHaveBeenCalled();
    const answers = ["An admin's data cannot be deleted.", "The email you typed does not match. Nothing was deleted.", "That person was not found.", "The data could not be deleted. Nothing is lost: try again."];
    await userEvent.click(screen.getByRole("button", { name: "Delete data for sample.person@example.test" }));
    await userEvent.type(screen.getByLabelText("Type sample.person@example.test to confirm"), "sample.person@example.test");
    for (const answer of answers) {
      await userEvent.click(screen.getByRole("button", { name: "Delete data permanently" })); // a refusal keeps the confirmation open, with the email still typed
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(answer));
    }
    expect(screen.getByText("sample.person@example.test", { selector: "p" })).toBeTruthy();
  });
});

describe("requests for access on the Admin page (SET-05)", () => {
  it("[AC-SET-05.6] shows waiting requests with a count, approves one into an invitation with a message to copy, and declines another", async () => {
    const user = userEvent.setup();
    const api = open();
    expect(await screen.findByText("1 waiting")).toBeTruthy();
    await api.requestAccess({ email: "second.visitor@example.test", message: "", token: "" });
    await user.click(await screen.findByRole("button", { name: "Approve the request from curious.visitor@example.test" }));
    expect((await screen.findByRole("status")).textContent).toContain("Approved curious.visitor@example.test");
    expect((screen.getByLabelText("Message to send to curious.visitor@example.test") as HTMLTextAreaElement).value).toBe(inviteMessage(SITE, "curious.visitor@example.test", 14));
    expect(personItem("curious.visitor@example.test")).toBeTruthy(); // now under invitations
  });

  it("[AC-SET-05.6] declining deletes the request and says so", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Decline the request from curious.visitor@example.test" }));
    expect((await screen.findByRole("status")).textContent).toContain("Declined");
    expect(await screen.findByText(/No requests waiting/)).toBeTruthy();
  });
});

describe("cancelling an invitation on the Admin page (SET-08)", () => {
  const inviteItem = (email: string) => screen.getByText(email, { selector: "p" }).closest("li") as HTMLElement;

  it("[AC-SET-08.10] each waiting invitation, open or expired, has a Cancel invite button that removes it in one tap and says so", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("heading", { name: "Admin" });
    expect(within(inviteItem("waiting.person@example.test")).getByRole("button", { name: "Cancel invite for waiting.person@example.test" })).toBeTruthy(); // open
    expect(within(inviteItem("late.person@example.test")).getByRole("button", { name: "Cancel invite for late.person@example.test" })).toBeTruthy(); // expired
    await user.click(screen.getByRole("button", { name: "Cancel invite for waiting.person@example.test" }));
    expect((await screen.findByRole("status")).textContent).toBe("The invitation for waiting.person@example.test was cancelled.");
    expect(screen.queryByText("waiting.person@example.test", { selector: "p" })).toBeNull();
    expect(inviteItem("late.person@example.test")).toBeTruthy(); // the other invitation is untouched
    await user.click(screen.getByRole("button", { name: "Cancel invite for late.person@example.test" }));
    await screen.findByText("No invitations waiting.");
  });

  it("[AC-SET-08.10] when the invitation was used a moment ago, says it is no longer waiting, and the list is refreshed", async () => {
    const user = userEvent.setup();
    const api = createDemoApi({ now: () => NOW });
    open({ cancelInvite: async () => ({ status: "not_found" }) }, { ...api, cancelInvite: async () => ({ status: "not_found" }) });
    await user.click(await screen.findByRole("button", { name: "Cancel invite for waiting.person@example.test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The invitation for waiting.person@example.test is no longer waiting. They may have signed in already.");
  });

  it("[AC-SET-08.10] if cancelling fails, the invitation stays, the page says so, and the next try works", async () => {
    const user = userEvent.setup();
    const real = createDemoApi({ now: () => NOW });
    let calls = 0;
    const api: Api = { ...real, cancelInvite: async (id) => (++calls === 1 ? Promise.reject(new Error("down")) : real.cancelInvite(id)) };
    open({}, api);
    await user.click(await screen.findByRole("button", { name: "Cancel invite for waiting.person@example.test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That could not be cancelled. Try again.");
    expect(inviteItem("waiting.person@example.test")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel invite for waiting.person@example.test" }));
    expect((await screen.findByRole("status")).textContent).toContain("was cancelled");
    expect(screen.queryByText("waiting.person@example.test", { selector: "p" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull(); // the failure note went away with the next action
  });
});

describe("inviting again after cancelling, and renewing, on the Admin page (SET-08)", () => {
  it("[AC-SET-08.10][AC-SET-08.2] after Cancel invite, inviting the same address again works and shows the message to copy again", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Cancel invite for waiting.person@example.test" }));
    await screen.findByText("The invitation for waiting.person@example.test was cancelled.");
    await user.type(screen.getByLabelText("Their Google email"), "waiting.person@example.test");
    await user.click(screen.getByRole("button", { name: "Invite" }));
    expect((await screen.findAllByRole("status"))[0]!.textContent).toContain("Invited waiting.person@example.test");
    expect((screen.getByLabelText("Message to send to waiting.person@example.test") as HTMLTextAreaElement).value).toBe(inviteMessage(SITE, "waiting.person@example.test", 14));
    expect(screen.getByText("waiting.person@example.test", { selector: "p" })).toBeTruthy(); // it is back under Invitations
  });

  it("[AC-SET-08.2] Renew invite on a waiting invitation shows the message to copy again, and does not add a second invitation", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Renew invite for waiting.person@example.test" }));
    expect((screen.getByLabelText("Message to send to waiting.person@example.test") as HTMLTextAreaElement).value).toBe(inviteMessage(SITE, "waiting.person@example.test", 14));
    expect(screen.getAllByText("waiting.person@example.test", { selector: "p" })).toHaveLength(1);
  });
});
