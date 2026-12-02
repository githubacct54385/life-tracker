import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import type { Api } from "../../api/types";
import { createDemoApi } from "../../demo/demoApi";
import { NoAccessPage } from "./NoAccessPage";
import { RequestAccessPage } from "./RequestAccessPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(overrides: Partial<Api> = {}) {
  const api: Api = { ...createDemoApi(), ...overrides };
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <RequestAccessPage />
      </ApiProvider>
    </MemoryRouter>,
  );
  return api;
}

describe("the request-access page (SET-05)", () => {
  it("[AC-SET-05.1] the 'No access' page offers 'Request access' and makes no call to the API", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <MemoryRouter>
        <NoAccessPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Request access" }).getAttribute("href")).toBe("/request-access");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[AC-SET-05.2] asks only for an email and an optional message of up to 200 characters, and sends them", async () => {
    const requestAccess = vi.fn().mockResolvedValue({ status: "received" });
    open({ requestAccess });
    const user = userEvent.setup();
    const email = await screen.findByLabelText("Your email");
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.getByLabelText(/Message/).getAttribute("maxlength")).toBe("200");
    const send = screen.getByRole("button", { name: "Send request" });
    expect((send as HTMLButtonElement).disabled).toBe(true); // nothing typed yet
    await user.type(email, "someone@example.test");
    await user.type(screen.getByLabelText(/Message/), "Hello");
    await user.click(send);
    expect(requestAccess).toHaveBeenCalledWith({ email: "someone@example.test", message: "Hello", token: "" });
  });

  it("[AC-SET-05.3] says the same thing after sending, and shows nothing about the email", async () => {
    open();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your email"), "someone@example.test");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe("Thank you. If the owner approves, they will let you know. Nothing more will happen on this page.");
    expect(document.body.textContent).not.toContain("someone@example.test");
  });

  it("[AC-SET-05.4] says the owner cannot take more requests when the cap is reached, and keeps the form for another try", async () => {
    open({ requestAccess: async () => ({ status: "full" }) });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your email"), "someone@example.test");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The owner cannot take more requests right now. Please try again later.");
    expect(screen.getByRole("button", { name: "Send request" })).toBeTruthy();
  });

  it("[AC-SET-05.9] says requests are not open, and shows no form, when the server has not set the bot check up", async () => {
    open({ getAccessForm: async () => ({ available: false, siteKey: null }) });
    expect((await screen.findByRole("status")).textContent).toBe("Requests are not open right now.");
    expect(screen.queryByLabelText("Your email")).toBeNull();
  });

  it("[AC-SET-05.4] waits for the bot check before the button works, and sends its answer", async () => {
    const requestAccess = vi.fn().mockResolvedValue({ status: "received" });
    let callback: ((token: string) => void) | undefined;
    vi.stubGlobal("turnstile", { render: (_el: HTMLElement, options: { callback: (token: string) => void }) => { callback = options.callback; return "w1"; }, reset: vi.fn() });
    open({ requestAccess, getAccessForm: async () => ({ available: true, siteKey: "public-key" }) });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your email"), "someone@example.test");
    await waitFor(() => expect(callback).toBeDefined());
    expect((screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement).disabled).toBe(true);
    callback!("passed");
    await waitFor(() => expect((screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(requestAccess).toHaveBeenCalledWith({ email: "someone@example.test", message: "", token: "passed" });
  });
});
