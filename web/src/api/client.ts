import {
  adminPeopleResponseSchema,
  adminPersonSchema,
  availabilityResponseSchema,
  inviteResponseSchema,
  deleteMyDataResponseSchema,
  accessFormSchema,
  settingsSchema,
  adminAccessRequestsResponseSchema,
  meResponseSchema,
  documentListResponseSchema,
  giftListResponseSchema,
  groceryItemSchema,
  markResultSchema,
  planDetailSchema,
  passDetailSchema,
  passListResponseSchema,
  expenseSchema,
  planListResponseSchema,
  planSchema,
  taskSchema,
  groceryListResponseSchema,
  giftSchema,
  healthResponseSchema,
  importMileageResultSchema,
  maintenanceDocumentSchema,
  maintenanceListResponseSchema,
  maintenanceRecordSchema,
  servicePlaceSchema,
  placeListResponseSchema,
  serviceIntervalListResponseSchema,
  serviceIntervalSchema,
  readingListResponseSchema,
  REQUEST_GUARD_HEADER,
  REQUEST_GUARD_VALUE,
  saveReadingResultSchema,
  specialContributionListResponseSchema,
  specialContributionSchema,
  TIME_ZONE_HEADER,
  unavailableResponseSchema,
} from "@life-tracker/shared";
import { loadPreferences } from "../settings/preferences";
import type { Api, SavePassResult } from "./types";
import { reportUnavailable } from "./availabilityStatus";
import { setWaking } from "./wakeStatus";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`API request failed with status ${status}`);
  }
}

/** Neon Free suspends an idle database; the first request after that can fail with 503 while it wakes (ADR-0021). */
const JSON_HEADERS = { "content-type": "application/json" };
const WAKE_STATUS = 503;
const DEFAULT_RETRY_DELAY_MS = 3000;

export interface ClientOptions {
  /** Wait before the single retry. Tests pass 0. */
  retryDelayMs?: number;
  onWaking?: (waking: boolean) => void;
  /** Called when the server answers 401: the person is signed out (a session that ended, or one that was removed). Defaults to the login page. Tests pass their own. */
  onSignedOut?: () => void;
  /** The owner's time zone, sent with every request so the server dates new entries in it. Defaults to the Settings value. */
  timeZone?: () => string;
}

/** Where a signed-out person goes. Not from the pages that are for signed-out people, so they do not loop. */
const SIGNED_OUT_PAGES = ["/login", "/no-access", "/data-deleted", "/privacy", "/request-access"];
function goToLogin(): void {
  if (typeof window !== "undefined" && !SIGNED_OUT_PAGES.includes(window.location.pathname)) window.location.assign("/login");
}

const jsonBody = (method: "POST" | "PUT", body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});

/** The only place the UI talks to the real API. The fetch function is a parameter so tests can mock the network edge. */
export function createClient(
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
  { retryDelayMs = DEFAULT_RETRY_DELAY_MS, onWaking = setWaking, onSignedOut = goToLogin, timeZone = () => loadPreferences().timeZone }: ClientOptions = {},
): Api {
  async function send(path: string, init: RequestInit = {}, accepted: number[] = []): Promise<Response> {
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    headers.set(TIME_ZONE_HEADER, timeZone());
    if (method !== "GET") headers.set(REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE);
    let response = await fetchImpl(path, { ...init, method, headers });
    // AC-FND-05.4: retry once (reads only, so a write is never sent twice) while the UI shows a loading state.
    if (response.status === WAKE_STATUS && method === "GET") {
      onWaking(true);
      try {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        response = await fetchImpl(path, { ...init, method, headers });
      } finally {
        onWaking(false);
      }
    }
    if (response.status === WAKE_STATUS) await noteUnavailable(response);
    if (response.status === 401 && !accepted.includes(401)) onSignedOut(); // a caller that accepts 401 is asking "am I signed in?", so it is not sent to the login page
    if (!response.ok && !accepted.includes(response.status)) throw new ApiError(response.status);
    return response;
  }

  /** A 503 that names a part (OPS-14) tells the banner which one is down. Any other 503 body is ignored. */
  async function noteUnavailable(response: Response): Promise<void> {
    try {
      const body = unavailableResponseSchema.safeParse(await response.clone().json());
      if (body.success) reportUnavailable(body.data.part);
    } catch {
      // Not JSON: nothing to report.
    }
  }

  /** The `error` word of a refusal body, or undefined when there is none. */
  async function errorOf(response: Response): Promise<{ error?: string }> {
    return (await response.json().catch(() => ({}))) as { error?: string };
  }

  async function request(path: string, init: RequestInit = {}): Promise<unknown> {
    return (await send(path, init)).json();
  }

  // 409 is an answer, not a failure: the reading needs the owner's confirmation first.
  async function save(path: string, method: "POST" | "PUT", miles: number, confirmed?: boolean) {
    const body = JSON.stringify(confirmed ? { miles, confirmed: true } : { miles });
    const response = await send(path, { method, body, headers: { "content-type": "application/json" } }, [409]);
    return saveReadingResultSchema.parse(await response.json());
  }

  async function changeAccess(id: number, action: "remove" | "restore") {
    const response = await send(`/api/admin/people/${id}/${action}`, { method: "POST" }, [404, 409]);
    if (response.status === 404) return { status: "not_found" } as const;
    if (response.status === 409) return { status: "cannot_remove_admin" } as const;
    return { status: "changed", person: adminPersonSchema.parse(await response.json()) } as const;
  }

  /** The answer to saving a pass: saved, or the reason it was not (400 and 409 are answers, not failures). */
  async function savedPass(response: Response): Promise<SavePassResult> {
    if (response.ok) return { status: "saved", detail: passDetailSchema.parse(await response.json()) };
    const { error } = await errorOf(response);
    if (error === "invalid_renewal" || error === "visits_outside_dates" || error === "pass_limit") return { status: error };
    throw new ApiError(response.status);
  }

  return {
    async health() {
      return healthResponseSchema.parse(await request("/api/health"));
    },
    async getAvailability() {
      return availabilityResponseSchema.parse(await request("/api/health/parts"));
    },
    async listReadings() {
      return readingListResponseSchema.parse(await request("/api/odometer"));
    },
    async listAllReadings() {
      return readingListResponseSchema.parse(await request("/api/odometer?all=1"));
    },
    logReading: (miles, confirmed) => save("/api/odometer", "POST", miles, confirmed),
    editReading: (id, miles, confirmed) => save(`/api/odometer/${id}`, "PUT", miles, confirmed),
    async deleteReading(id) {
      await send(`/api/odometer/${id}`, { method: "DELETE" });
    },
    async listGifts() {
      return giftListResponseSchema.parse(await request("/api/gifts"));
    },
    async logGift(gift) {
      return giftSchema.parse(await (await send("/api/gifts", { method: "POST", body: JSON.stringify(gift), headers: JSON_HEADERS })).json());
    },
    async editGift(id, gift) {
      return giftSchema.parse(await (await send(`/api/gifts/${id}`, { method: "PUT", body: JSON.stringify(gift), headers: JSON_HEADERS })).json());
    },
    async deleteGift(id) {
      await send(`/api/gifts/${id}`, { method: "DELETE" });
    },
    async listSpecialContributions() {
      return specialContributionListResponseSchema.parse(await request("/api/gifts/special"));
    },
    async logSpecialContribution(contribution) {
      return specialContributionSchema.parse(await (await send("/api/gifts/special", { method: "POST", body: JSON.stringify(contribution), headers: JSON_HEADERS })).json());
    },
    async editSpecialContribution(id, contribution) {
      return specialContributionSchema.parse(await (await send(`/api/gifts/special/${id}`, { method: "PUT", body: JSON.stringify(contribution), headers: JSON_HEADERS })).json());
    },
    async deleteSpecialContribution(id) {
      await send(`/api/gifts/special/${id}`, { method: "DELETE" });
    },

    async importReadings(rows) {
      const init = { method: "POST", body: JSON.stringify({ rows }), headers: { "content-type": "application/json" } };
      return importMileageResultSchema.parse(await (await send("/api/odometer/import", init)).json());
    },

    async listGroceries() {
      return groceryListResponseSchema.parse(await request("/api/groceries"));
    },
    // 409 "list_full" is an answer, not a failure. A repeated add answers 200 with the item that is already there.
    async addGrocery(item) {
      const response = await send("/api/groceries", { method: "POST", body: JSON.stringify(item), headers: JSON_HEADERS }, [409]);
      if (response.status === 409) return { status: "list_full" };
      return { status: response.status === 201 ? "added" : "already_added", item: groceryItemSchema.parse(await response.json()) };
    },
    async editGrocery(id, item) {
      return groceryItemSchema.parse(await request(`/api/groceries/${id}`, jsonBody("PUT", item)));
    },
    async deleteGrocery(id) {
      await send(`/api/groceries/${id}`, { method: "DELETE" });
    },
    async clearGroceries() {
      await send("/api/groceries", { method: "DELETE" });
    },
    async listHomeworkPlans() {
      return planListResponseSchema.parse(await request("/api/homework/plans"));
    },
    // 400 "invalid_plan" and 409 "plan_limit" are answers, not failures.
    async createHomeworkPlan(plan) {
      const response = await send("/api/homework/plans", jsonBody("POST", plan), [400, 409]);
      if (response.status === 201) return { status: "created", detail: planDetailSchema.parse(await response.json()) };
      const { error } = await errorOf(response);
      if (error === "plan_limit" || error === "invalid_plan") return { status: error };
      throw new ApiError(response.status);
    },
    async copyHomeworkPlan(sourceId, request) {
      const response = await send(`/api/homework/plans/${sourceId}/copy`, jsonBody("POST", request), [400, 409]);
      if (response.status === 201) return { status: "created", detail: planDetailSchema.parse(await response.json()) };
      const { error } = await errorOf(response);
      if (error === "plan_limit" || error === "invalid_plan") return { status: error };
      throw new ApiError(response.status);
    },
    async deleteHomeworkPlan(id) {
      await send(`/api/homework/plans/${id}`, { method: "DELETE" });
    },
    async getHomeworkPlan(id) {
      return planDetailSchema.parse(await request(`/api/homework/plans/${id}`));
    },
    async renameHomeworkPlan(id, name) {
      return planSchema.parse(await request(`/api/homework/plans/${id}`, jsonBody("PUT", { name })));
    },
    async addHomeworkTask(planId, task) {
      const response = await send(`/api/homework/plans/${planId}/tasks`, jsonBody("POST", task), [409]);
      if (response.status === 409) return { status: "task_limit" };
      return { status: "added", task: taskSchema.parse(await response.json()) };
    },
    async renameHomeworkTask(planId, taskId, title) {
      return taskSchema.parse(await request(`/api/homework/plans/${planId}/tasks/${taskId}`, jsonBody("PUT", { title })));
    },
    async removeHomeworkTask(planId, taskId) {
      const response = await send(`/api/homework/plans/${planId}/tasks/${taskId}`, { method: "DELETE" }, [409]);
      if (response.status === 204) return "removed";
      const body = await errorOf(response);
      return body.error === "last_task" ? "last_task" : "task_has_marks";
    },
    async reorderHomeworkTasks(planId, taskIds) {
      const body = (await request(`/api/homework/plans/${planId}/tasks/reorder`, jsonBody("POST", { taskIds }))) as { tasks: unknown[] };
      return body.tasks.map((task) => taskSchema.parse(task));
    },
    async setHomeworkOffDay(planId, day, off) {
      const response = await send(`/api/homework/plans/${planId}/off-days/${day}`, { method: off ? "PUT" : "DELETE" }, [409]);
      if (response.status !== 409) return "ok";
      const body = await errorOf(response);
      return body.error === "day_has_marks" ? "day_has_marks" : "not_a_plan_day";
    },
    async setHomeworkMark(planId, mark) {
      const response = await send(`/api/homework/plans/${planId}/marks`, jsonBody("PUT", mark), [400, 409]);
      if (response.ok) return { status: "ok", mark: markResultSchema.parse(await response.json()).mark };
      const { error } = await errorOf(response);
      if (error === "bad_choice" || error === "future_day" || error === "not_a_plan_day") return { status: error };
      throw new ApiError(response.status);
    },
    async listPasses() {
      return passListResponseSchema.parse(await request("/api/passes"));
    },
    // 400 and 409 answers say why a pass was not saved; they are answers, not failures.
    async createPass(pass) {
      return savedPass(await send("/api/passes", jsonBody("POST", pass), [400, 409]));
    },
    async updatePass(id, pass) {
      return savedPass(await send(`/api/passes/${id}`, jsonBody("PUT", pass), [400, 409]));
    },
    async deletePass(id) {
      await send(`/api/passes/${id}`, { method: "DELETE" });
    },
    async getPass(id) {
      return passDetailSchema.parse(await request(`/api/passes/${id}`));
    },
    async setPassVisit(id, day, personIds) {
      const response = await send(`/api/passes/${id}/visits/${day}`, jsonBody("PUT", { personIds }), [400]);
      if (response.status === 204) return "ok";
      const { error } = await errorOf(response);
      if (error === "outside_dates" || error === "unknown_person") return error;
      throw new ApiError(response.status);
    },
    async removePassVisit(id, day) {
      await send(`/api/passes/${id}/visits/${day}`, { method: "DELETE" });
    },
    async setPassCharge(id, period, charge) {
      await send(`/api/passes/${id}/charges/${period}`, jsonBody("PUT", charge));
    },
    async resetPassCharge(id, period) {
      await send(`/api/passes/${id}/charges/${period}`, { method: "DELETE" });
    },
    async addPassExpense(id, expense) {
      const response = await send(`/api/passes/${id}/expenses`, jsonBody("POST", expense), [400, 409]);
      if (response.status === 201) return { status: "added", expense: expenseSchema.parse(await response.json()) };
      const { error } = await errorOf(response);
      if (error === "expense_limit" || error === "no_such_visit") return { status: error };
      throw new ApiError(response.status);
    },
    async removePassExpense(id, expenseId) {
      await send(`/api/passes/${id}/expenses/${expenseId}`, { method: "DELETE" });
    },
    async listMaintenance() {
      return maintenanceListResponseSchema.parse(await request("/api/maintenance"));
    },
    async listServicePlaces() {
      return placeListResponseSchema.parse(await request("/api/maintenance/places"));
    },
    async logMaintenance(service) {
      return maintenanceRecordSchema.parse(await (await send("/api/maintenance", { method: "POST", body: JSON.stringify(service), headers: JSON_HEADERS })).json());
    },
    async editMaintenance(id, service) {
      return maintenanceRecordSchema.parse(await (await send(`/api/maintenance/${id}`, { method: "PUT", body: JSON.stringify(service), headers: JSON_HEADERS })).json());
    },
    async deleteMaintenance(id) {
      await send(`/api/maintenance/${id}`, { method: "DELETE" });
    },
    async renameServicePlace(id, name) {
      const response = await send(`/api/maintenance/places/${id}`, { method: "PUT", body: JSON.stringify({ name }), headers: JSON_HEADERS }, [409]);
      return response.status === 409 ? { status: "name_taken" } : { status: "saved", place: servicePlaceSchema.parse(await response.json()) };
    },
    async deleteServicePlace(id) {
      return (await send(`/api/maintenance/places/${id}`, { method: "DELETE" }, [409])).status === 409 ? "in_use" : "deleted";
    },
    async signOut() {
      await send("/api/auth/signout", { method: "POST" });
    },
    async getSettings() {
      return settingsSchema.parse(await request("/api/me/settings"));
    },
    async saveSettings(patch) {
      return settingsSchema.parse(await request("/api/me/settings", jsonBody("PUT", patch)));
    },
    async checkSignedIn() {
      const response = await send("/api/me", {}, [401]);
      await response.text().catch(() => undefined); // read the body to the end, so the request is finished and the browser's network goes quiet
      return response.ok;
    },
    async getMe() {
      return meResponseSchema.parse(await request("/api/me"));
    },
    async listPeople() {
      return adminPeopleResponseSchema.parse(await request("/api/admin/people"));
    },
    async invitePerson(email) {
      const response = await send("/api/admin/invites", jsonBody("POST", { email }), [400, 409]);
      if (response.status === 400) return { status: "invalid" };
      if (response.status === 409) return { status: "already_a_person" };
      return { status: "invited", invite: inviteResponseSchema.parse(await response.json()).invite };
    },
    async cancelInvite(id) {
      const response = await send(`/api/admin/invites/${id}/cancel`, { method: "POST" }, [404]);
      return response.status === 404 ? { status: "not_found" } : { status: "cancelled" };
    },
    async removeAccess(id) {
      return changeAccess(id, "remove");
    },
    async restoreAccess(id) {
      return changeAccess(id, "restore");
    },
    async deletePersonData(id, email) {
      const response = await send(`/api/admin/people/${id}/delete`, jsonBody("POST", { email }), [400, 404, 409]);
      if (response.status === 404) return { status: "not_found" };
      if (response.status === 400) return { status: "confirmation_mismatch" };
      if (response.status === 409) return { status: ((await response.json()) as { error?: string }).error === "cannot_delete_admin" ? "cannot_delete_admin" : "confirmation_mismatch" };
      return { status: "deleted" };
    },
    async deleteMyData(email) {
      const response = await send("/api/me/delete", jsonBody("POST", { email }), [400, 404, 409]);
      if (response.status === 404) return { status: "confirmation_mismatch" }; // not told apart: nothing was deleted
      if (response.status === 400) return { status: "confirmation_mismatch" };
      if (response.status === 409) return { status: ((await response.json()) as { error?: string }).error === "cannot_delete_admin" ? "cannot_delete_admin" : "confirmation_mismatch" };
      return { status: "deleted", on: deleteMyDataResponseSchema.parse(await response.json()).on };
    },
    async getAccessForm() {
      return accessFormSchema.parse(await request("/api/access-requests/form"));
    },
    async requestAccess(input) {
      const response = await send("/api/access-requests", jsonBody("POST", input), [400, 429, 503]);
      if (response.status === 429) return { status: "full" };
      if (response.status === 503) return { status: "unavailable" };
      if (response.status === 400) return { status: ((await response.json()) as { error?: string }).error === "bot_check_failed" ? "bot_check_failed" : "invalid" };
      return { status: "received" };
    },
    async listAccessRequests() {
      return adminAccessRequestsResponseSchema.parse(await request("/api/admin/requests"));
    },
    async decideAccessRequest(id, decision) {
      const response = await send(`/api/admin/requests/${id}/${decision}`, { method: "POST" }, [404]);
      if (response.status === 404) return { status: "not_found" };
      return (await response.json() as { alreadyAPerson?: boolean }).alreadyAPerson ? { status: "already_a_person" } : { status: "done" };
    },
    async listServiceIntervals() {
      return serviceIntervalListResponseSchema.parse(await request("/api/maintenance/intervals"));
    },
    async saveServiceInterval(interval) {
      return serviceIntervalSchema.parse(await request("/api/maintenance/intervals", jsonBody("PUT", interval)));
    },
    async deleteServiceInterval(id) {
      await send(`/api/maintenance/intervals/${id}`, { method: "DELETE" });
    },
    async listDocuments() {
      return documentListResponseSchema.parse(await request("/api/maintenance/documents"));
    },
    // The file is the whole body. Its type is read from its own bytes on the server, so the header is only a generic label.
    // A refusal is an answer, not a failure: the server says why and nothing was stored.
    async uploadDocument(recordId, file) {
      const init = { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } };
      const response = await send(`/api/maintenance/${recordId}/documents`, init, [404, 409, 413, 415]);
      if (response.status === 201) return { status: "saved", document: maintenanceDocumentSchema.parse(await response.json()) };
      if (response.status === 409) return { status: (await errorOf(response)).error === "too_much" ? "too_much" : "limit_reached" };
      const refusals = { 404: "not_found", 413: "too_large", 415: "unsupported_type" } as const;
      return { status: refusals[response.status as keyof typeof refusals] };
    },
    async deleteDocument(id) {
      await send(`/api/maintenance/documents/${id}`, { method: "DELETE" });
    },
    documentUrl: (document) => `/api/maintenance/documents/${document.id}`,
    documentDownloadUrl: (document) => `/api/maintenance/documents/${document.id}?download=1`,
  };
}
