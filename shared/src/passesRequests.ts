// Request shapes for passes (PAS-01). Kept apart from passes.ts so the browser, which only reads answers, does not carry the request checks.
import { z } from "zod";
import { isoDateSchema } from "./homework.js";
import { BILLINGS, PASS_LIMITS } from "./passes.js";

const trimmed = (max: number) => z.string().trim().max(max);
const cents = z.number().int().min(0).max(PASS_LIMITS.maxCents);

/** A person on a pass. `id` is sent when an existing person is kept (so their visits stay), and left out for a new one. */
export const passPersonInputSchema = z.object({
  id: z.number().int().positive().optional(),
  name: trimmed(PASS_LIMITS.personName).min(1),
  tier: trimmed(PASS_LIMITS.tier),
  priceCents: cents,
  walkUpCents: cents.nullable(),
});
export type PassPersonInput = z.infer<typeof passPersonInputSchema>;

export const savePassRequestSchema = z
  .object({
    name: trimmed(PASS_LIMITS.name).min(1),
    billing: z.enum(BILLINGS),
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable(),
    renewedFromId: z.number().int().positive().nullable(),
    people: z.array(passPersonInputSchema).min(1).max(PASS_LIMITS.maxPeople),
  })
  .refine((pass) => pass.endDate === null || pass.endDate >= pass.startDate, "The end date cannot be before the start date.");
export type SavePassRequest = z.infer<typeof savePassRequestSchema>;

/** Who went on a day. The day is in the address. */
export const visitRequestSchema = z.object({ personIds: z.array(z.number().int().positive()).min(1).max(PASS_LIMITS.maxPeople) });
export type VisitRequest = z.infer<typeof visitRequestSchema>;

/** Fixes what a charge was and when the card was charged. The period is in the address. */
export const chargeRequestSchema = z.object({ chargedOn: isoDateSchema, amountCents: cents });
export type ChargeRequest = z.infer<typeof chargeRequestSchema>;

export const addExpenseRequestSchema = z.object({
  label: trimmed(PASS_LIMITS.expenseLabel).min(1),
  amountCents: cents,
  spentOn: isoDateSchema,
  visitDay: isoDateSchema.nullable(),
});
export type AddExpenseRequest = z.infer<typeof addExpenseRequestSchema>;
