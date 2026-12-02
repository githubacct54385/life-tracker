import { describe, expect, it } from "vitest";
import { ACCESS_MESSAGE_MAX, ACCESS_REQUEST_CAP, ACCESS_REQUEST_DAYS, accessFormSchema, adminAccessRequestSchema, adminAccessRequestsResponseSchema, requestAccessSchema } from "./accessRequest";

describe("a request for access (SET-05)", () => {
  it("[AC-SET-05.2] asks only for an email and an optional message: the email is tidied, and a missing message or token becomes empty", () => {
    expect(requestAccessSchema.parse({ email: "  Visitor@Example.TEST " })).toEqual({ email: "visitor@example.test", message: "", token: "" });
    expect(requestAccessSchema.parse({ email: "a@b.co", message: "  hello  ", token: "t" })).toEqual({ email: "a@b.co", message: "hello", token: "t" });
  });

  it("[AC-SET-05.2] refuses a missing or bad email, a message over 200 characters and a token that is far too long, and accepts exactly 200", () => {
    for (const bad of [{}, { email: "x" }, { email: "a b@c.d" }, { email: "a@b" }, { email: "a@b.co", message: "x".repeat(ACCESS_MESSAGE_MAX + 1) }, { email: "a@b.co", token: "x".repeat(4097) }]) {
      expect(requestAccessSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 60)).toBe(false);
    }
    expect(requestAccessSchema.safeParse({ email: "a@b.co", message: "x".repeat(ACCESS_MESSAGE_MAX) }).success).toBe(true);
  });

  it("[AC-SET-05.4][AC-SET-05.6] keeps at most 50 requests waiting, for at most 30 days", () => {
    expect(ACCESS_REQUEST_CAP).toBe(50);
    expect(ACCESS_REQUEST_DAYS).toBe(30);
  });

  it("[AC-SET-05.8] tells the page whether the door is open and which public key draws the bot check, and lists requests for the admin", () => {
    expect(accessFormSchema.parse({ available: true, siteKey: "key" })).toEqual({ available: true, siteKey: "key" });
    expect(accessFormSchema.parse({ available: false, siteKey: null })).toEqual({ available: false, siteKey: null });
    expect(accessFormSchema.safeParse({ available: "yes", siteKey: null }).success).toBe(false);
    const request = { id: 1, email: "a@b.co", message: "", createdAt: "2026-12-01T10:00:00.000Z" };
    expect(adminAccessRequestsResponseSchema.parse({ requests: [request] })).toEqual({ requests: [request] });
    expect(adminAccessRequestSchema.safeParse({ ...request, id: 0 }).success).toBe(false);
  });
});
