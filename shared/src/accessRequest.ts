import { z } from "zod";

// Asking for access (SET-05). The one write a signed-out visitor may make. It collects an email and an optional short message, nothing else.
// The answer never says whether the email already has access or a request, so it cannot be used to find out who has an account.

export const ACCESS_MESSAGE_MAX = 200;
/** How many requests can wait at once, and how many days one is kept. Beyond the cap the app stores nothing and says so. */
export const ACCESS_REQUEST_CAP = 50;
export const ACCESS_REQUEST_DAYS = 30;

const emailSchema = z.string().trim().toLowerCase().min(3).max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "That does not look like an email address.");

export const requestAccessSchema = z.object({
  email: emailSchema,
  message: z.string().trim().max(ACCESS_MESSAGE_MAX).default(""),
  /** The Turnstile answer from the page's bot check. Missing is refused by the server when the check is set up. */
  token: z.string().max(4096).default(""),
});
export type RequestAccessInput = z.input<typeof requestAccessSchema>;

/** What the form needs to know before it is shown: is the door open, and which public site key draws the bot check. The key is public by design. */
export const accessFormSchema = z.object({ available: z.boolean(), siteKey: z.string().nullable() });
export type AccessForm = z.infer<typeof accessFormSchema>;

/** The browser's view of the answer. "received" is the same whether or not the email is known. */
export type RequestAccessResult = { status: "received" } | { status: "full" } | { status: "unavailable" } | { status: "bot_check_failed" } | { status: "invalid" };

/** A request as the admin sees it. The message is shown only to an admin, and never logged. */
export const adminAccessRequestSchema = z.object({ id: z.number().int().positive(), email: z.string(), message: z.string(), createdAt: z.string() });
export type AdminAccessRequest = z.infer<typeof adminAccessRequestSchema>;
export const adminAccessRequestsResponseSchema = z.object({ requests: z.array(adminAccessRequestSchema) });
export type AdminAccessRequestsResponse = z.infer<typeof adminAccessRequestsResponseSchema>;

export type AccessRequestDecision = { status: "done" } | { status: "not_found" } | { status: "already_a_person" };
