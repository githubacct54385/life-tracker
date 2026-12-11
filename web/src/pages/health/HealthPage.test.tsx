import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../../api/ApiContext";
import { createDemoApi } from "../../demo/demoApi";
import { HealthPage } from "./HealthPage";

afterEach(cleanup);

describe("Health screen", () => {
  it("offers Weight and nothing about workouts or Apple Health, because workouts are tracked in a separate app", () => {
    render(
      <MemoryRouter>
        <ApiProvider api={createDemoApi()}>
          <HealthPage />
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Weight" }).getAttribute("href")).toBe("/health/weight");
    expect(screen.queryByRole("link", { name: /workout/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /apple health/i })).toBeNull();
  });
});
