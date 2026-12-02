import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { announceDemoNote, DEMO_NOTE, DemoNote, DemoReadOnlyError, dismissDemoNote, useDemoMode, DemoModeProvider } from "./demoNote";

afterEach(() => {
  cleanup();
  dismissDemoNote();
});

describe("the demo note (SET-10)", () => {
  it("[AC-SET-10.14] shows nothing until a change is tried, shows one note however many times it is tried, hides on Dismiss, and shows again on the next try", async () => {
    render(<DemoNote />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      announceDemoNote();
      announceDemoNote();
    });
    const notes = screen.getAllByRole("status");
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toContain(DEMO_NOTE);
    expect(screen.getByRole("link", { name: "Request access" }).getAttribute("href")).toBe("/request-access");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => announceDemoNote());
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("[AC-SET-10.14] shows the same note in every place that is watching, and hides it in all of them together", () => {
    render(
      <>
        <DemoNote />
        <DemoNote />
      </>,
    );
    act(() => announceDemoNote());
    expect(screen.getAllByRole("status")).toHaveLength(2);
    act(() => dismissDemoNote());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("[AC-SET-10.14] the read-only error carries the note itself, and the real app is not in demo mode unless told so", () => {
    const error = new DemoReadOnlyError();
    expect(error.message).toBe(DEMO_NOTE);
    expect(error.name).toBe("DemoReadOnlyError");
    expect(error).toBeInstanceOf(Error);
    const Probe = () => <p>{useDemoMode() ? "demo" : "real"}</p>;
    render(<Probe />);
    expect(screen.getByText("real")).toBeTruthy();
    cleanup();
    render(
      <DemoModeProvider value={true}>
        <Probe />
      </DemoModeProvider>,
    );
    expect(screen.getByText("demo")).toBeTruthy();
  });
});
