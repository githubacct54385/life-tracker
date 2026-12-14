import type { AddExpenseRequest, ChargeRequest, PassDetail, PassExpense, PassListResponse, SavePassRequest, AddTaskRequest, CopyPlanRequest, CreatePlanRequest, HomeworkMark, HomeworkPlan, HomeworkTask, MarkRequest, PlanDetail, PlanListResponse, CancelInviteResult, SaveSettingsRequest, Settings, AccessChangeResult, AccessForm, AccessRequestDecision, AdminAccessRequestsResponse, RequestAccessResult, DeleteDataResult, DeleteMyDataResult, AddGroceryRequest, AdminPeopleResponse, InvitePersonResult, MeResponse, AvailabilityResponse, DocumentListResponse, EditGroceryRequest, GroceryItem, GroceryListResponse, MaintenanceDocument, MaintenanceListResponse, MaintenanceRecord, PlaceListResponse, SaveMaintenanceRequest, SaveServiceIntervalRequest, ServiceInterval, ServiceIntervalListResponse, ServicePlace, GiftListResponse, GiftRecord, HealthResponse, ImportMileageResult, ImportRow, ReadingListResponse, SaveGiftRequest, SaveReadingResult, SaveSpecialContributionRequest, SpecialContributionListResponse, SpecialContributionRecord } from "@life-tracker/shared";

/** What happens to an uploaded document (MIL-07). The server decides; nothing is stored unless the status is "saved". */
export type UploadDocumentResult = { status: "saved"; document: MaintenanceDocument } | { status: "too_large" | "unsupported_type" | "limit_reached" | "too_much" | "not_found" };

/** What happens to an added grocery item. "list_full" means the list holds its limit of items and nothing was added (GRO-01). */
export type AddGroceryResult = { status: "added" | "already_added"; item: GroceryItem } | { status: "list_full" };

/** What happens to a new homework plan (HWK-01). Only "created" saves anything. */
export type CreateHomeworkPlanResult = { status: "created"; detail: PlanDetail } | { status: "invalid_plan" | "plan_limit" };
/** The same answers for a copy (HWK-03). A plan that is not the person's is "not found" (an ApiError), like getHomeworkPlan. */
export type CopyHomeworkPlanResult = CreateHomeworkPlanResult;
export type AddHomeworkTaskResult = { status: "added"; task: HomeworkTask } | { status: "task_limit" };
export type RemoveHomeworkTaskResult = "removed" | "task_has_marks" | "last_task";
export type SetOffDayResult = "ok" | "not_a_plan_day" | "day_has_marks";
export type SetHomeworkMarkResult = { status: "ok"; mark: HomeworkMark | null } | { status: "bad_choice" | "future_day" | "not_a_plan_day" };

/** What happens to a saved pass (PAS-01). Only "saved" stores anything. */
export type SavePassResult = { status: "saved"; detail: PassDetail } | { status: "invalid_renewal" | "visits_outside_dates" | "pass_limit" };
export type SetPassVisitResult = "ok" | "outside_dates" | "unknown_person";
export type AddPassExpenseResult = { status: "added"; expense: PassExpense } | { status: "expense_limit" | "no_such_visit" };

/**
 * The one interface the UI uses to reach data (ADR-0014). `client.ts` implements it over HTTP and
 * `demo/demoApi.ts` implements it with fake data in the browser. Every feature story adds its methods
 * here, to both implementations, and to the shared contract test (`contract.test.ts`).
 */
export interface Api {
  health(): Promise<HealthResponse>;
  /** One word for each part the server depends on (database, documents, sign-in check), so the app can say which is down and notice when it is back (OPS-14). */
  getAvailability(): Promise<AvailabilityResponse>;
  /** Recent odometer readings, newest first (MIL-01). */
  listReadings(): Promise<ReadingListResponse>;
  /** Every odometer reading, newest first, for the stats screen (MIL-03). */
  listAllReadings(): Promise<ReadingListResponse>;
  /** Saves a new reading, dated when it is saved. Without `confirmed`, a reading that trips a sanity check is not saved and comes back as warnings. */
  logReading(miles: number, confirmed?: boolean): Promise<SaveReadingResult>;
  /** Changes a reading's value and keeps its date. Same confirmation rule as `logReading`. */
  editReading(id: number, miles: number, confirmed?: boolean): Promise<SaveReadingResult>;
  /** Removes a reading for good. */
  deleteReading(id: number): Promise<void>;
  /** Regular gifts, newest month first (GIV-01). */
  listGifts(): Promise<GiftListResponse>;
  /** Saves a gift as entered: the month it is for can differ from the date given. */
  logGift(gift: SaveGiftRequest): Promise<GiftRecord>;
  /** Replaces every field of a gift. */
  editGift(id: number, gift: SaveGiftRequest): Promise<GiftRecord>;
  /** Removes a gift for good. */
  deleteGift(id: number): Promise<void>;
  /** Special contributions, newest first. Separate from regular gifts (GIV-02). */
  listSpecialContributions(): Promise<SpecialContributionListResponse>;
  /** Saves a special contribution: it has an occasion instead of a "for" month. */
  logSpecialContribution(contribution: SaveSpecialContributionRequest): Promise<SpecialContributionRecord>;
  /** Replaces every field of a special contribution. */
  editSpecialContribution(id: number, contribution: SaveSpecialContributionRequest): Promise<SpecialContributionRecord>;
  /** Removes a special contribution for good. */
  deleteSpecialContribution(id: number): Promise<void>;
  /** Adds readings parsed from the owner's spreadsheet (MIL-04). Rows already stored are skipped, so importing twice adds nothing. */
  importReadings(rows: ImportRow[]): Promise<ImportMileageResult>;
  /** The person's grocery list, in the order it was written (GRO-01). */
  listGroceries(): Promise<GroceryListResponse>;
  /** Adds an item. The caller chooses its id (a UUID), so sending the same request twice makes one item. Without a section the server guesses one from the name. */
  addGrocery(item: AddGroceryRequest): Promise<AddGroceryResult>;
  /** Replaces every field of an item except its id: this is how an item is marked found, renamed or moved to another section. */
  editGrocery(id: string, item: EditGroceryRequest): Promise<GroceryItem>;
  /** Removes one item. */
  deleteGrocery(id: string): Promise<void>;
  /** Finish trip and clear list: deletes every item for good. Nothing is kept (AC-GRO-01.5). */
  clearGroceries(): Promise<void>;
  /** The person's homework plans (HWK-01). */
  listHomeworkPlans(): Promise<PlanListResponse>;
  /** Makes a plan with its tasks. Bad dates, no covered day, or too many plans come back as a status, and nothing is saved. */
  createHomeworkPlan(plan: CreatePlanRequest): Promise<CreateHomeworkPlanResult>;
  /** A new plan with the tasks and choice options of plan `sourceId`, and none of its marks or breaks (HWK-03). Bad dates or too many plans come back as a status. */
  copyHomeworkPlan(sourceId: number, request: CopyPlanRequest): Promise<CopyHomeworkPlanResult>;
  /** Removes a plan with its tasks, breaks and marks (HWK-03). Another person's plan is "not found" (an ApiError). */
  deleteHomeworkPlan(id: number): Promise<void>;
  /** One plan with its tasks, break days and marks. Another person's plan is "not found" (an ApiError). */
  getHomeworkPlan(id: number): Promise<PlanDetail>;
  renameHomeworkPlan(id: number, name: string): Promise<HomeworkPlan>;
  addHomeworkTask(planId: number, task: AddTaskRequest): Promise<AddHomeworkTaskResult>;
  renameHomeworkTask(planId: number, taskId: number, title: string): Promise<HomeworkTask>;
  /** A task that has marks, or the last task of a plan, is not removed. */
  removeHomeworkTask(planId: number, taskId: number): Promise<RemoveHomeworkTaskResult>;
  /** Puts the tasks in the order given, which must list every task of the plan once. */
  reorderHomeworkTasks(planId: number, taskIds: number[]): Promise<HomeworkTask[]>;
  /** Switches a covered date off (a break) or back on. A date with marks is not switched off. */
  setHomeworkOffDay(planId: number, day: string, off: boolean): Promise<SetOffDayResult>;
  /** Saves one mark; a blank value clears it. Future days, break days and values that are not on a choice board are refused. */
  setHomeworkMark(planId: number, mark: MarkRequest): Promise<SetHomeworkMarkResult>;
  /** The person's passes: active ones first, then ended ones, each with its cost per visit (PAS-01). */
  listPasses(): Promise<PassListResponse>;
  /** Makes a pass with its people. A bad link to an earlier pass, or too many passes, comes back as a status and nothing is saved. */
  createPass(pass: SavePassRequest): Promise<SavePassResult>;
  /** Changes a pass. People sent with their id are kept with their visits; people left out are removed with theirs. Another person's pass is "not found" (an ApiError). */
  updatePass(id: number, pass: SavePassRequest): Promise<SavePassResult>;
  deletePass(id: number): Promise<void>;
  /** One pass with its visits, its charges (assumed ones included) and its expenses. Another person's pass is "not found" (an ApiError). */
  getPass(id: number): Promise<PassDetail>;
  /** Records who went on a day, replacing what was there. A day before the start, after today (or the end) is refused. */
  setPassVisit(id: number, day: string, personIds: number[]): Promise<SetPassVisitResult>;
  removePassVisit(id: number, day: string): Promise<void>;
  /** Types in what a charge was and the day the card was charged. */
  setPassCharge(id: number, period: number, charge: ChargeRequest): Promise<void>;
  /** Goes back to the assumed charge. */
  resetPassCharge(id: number, period: number): Promise<void>;
  addPassExpense(id: number, expense: AddExpenseRequest): Promise<AddPassExpenseResult>;
  removePassExpense(id: number, expenseId: number): Promise<void>;
  /** Car services, newest first (MIL-05). */
  listMaintenance(): Promise<MaintenanceListResponse>;
  /** The shops used before, for the drop-down. */
  listServicePlaces(): Promise<PlaceListResponse>;
  /** Saves a service. The place is sent by name: an existing one (ignoring letter case) is reused, a new one is added. */
  logMaintenance(service: SaveMaintenanceRequest): Promise<MaintenanceRecord>;
  /** Replaces every field of a service. */
  editMaintenance(id: number, service: SaveMaintenanceRequest): Promise<MaintenanceRecord>;
  /** Removes a service for good. */
  deleteMaintenance(id: number): Promise<void>;
  /** Renames a place; its services keep pointing at it. A name another place has (ignoring letter case) is refused (MIL-06). */
  renameServicePlace(id: number, name: string): Promise<{ status: "saved"; place: ServicePlace } | { status: "name_taken" }>;
  /** Deletes a place only when no service uses it (MIL-06). */
  deleteServicePlace(id: number): Promise<"deleted" | "in_use">;
  /** How often each type of service is due (MIL-09). A type with no interval is never shown as due. */
  /** Ends this person's sign-in session (SET-07). Harmless when there is none, for example while Cloudflare Access is the only way in. */
  signOut(): Promise<void>;
  /** The person's settings that follow them between devices: time zone (SET-08). A value never saved is null. */
  getSettings(): Promise<Settings>;
  /** Saves the time zone and returns the saved settings. */
  saveSettings(patch: SaveSettingsRequest): Promise<Settings>;
  /** Whether anyone is signed in. A signed-out answer is a plain "no", never a redirect to the login page, so the homepage can use it (SET-10). */
  checkSignedIn(): Promise<boolean>;
  /** Who the signed-in person is: their role, so the Settings page knows whether to show the Admin entry (SET-08). */
  getMe(): Promise<MeResponse>;
  /** Admin only: everyone, and the invitations waiting or run out. Anyone else gets "not found" (an ApiError 404). */
  listPeople(): Promise<AdminPeopleResponse>;
  /** Admin only: invites a Google email. */
  invitePerson(email: string): Promise<InvitePersonResult>;
  /** Admin only: cancels an invitation that is still waiting (open or expired). */
  cancelInvite(id: number): Promise<CancelInviteResult>;
  /** Admin only: blocks a person on their next request and keeps their data. Never an admin. */
  removeAccess(id: number): Promise<AccessChangeResult>;
  /** Admin only: lets a removed person back in. */
  restoreAccess(id: number): Promise<AccessChangeResult>;
  /** Admin only: permanently deletes a person's data and the person. `email` is the person's email, typed again. Never an admin. */
  deletePersonData(id: number, email: string): Promise<DeleteDataResult>;
  /** Permanently deletes the signed-in person's own data and account (SET-09). `email` is their Google email, typed again. Never an admin. The sign-in session ends with it. */
  deleteMyData(email: string): Promise<DeleteMyDataResult>;
  /** Whether asking for access is open right now, and the public key the bot check needs (SET-05). Open to a signed-out visitor. */
  getAccessForm(): Promise<AccessForm>;
  /** Asks for access (SET-05): an email, an optional message of up to 200 characters, and the bot check's answer. The answer is the same whether or not the email is known. */
  requestAccess(input: { email: string; message: string; token: string }): Promise<RequestAccessResult>;
  /** Admin only: requests waiting for an answer, newest first. */
  listAccessRequests(): Promise<AdminAccessRequestsResponse>;
  /** Admin only: approving makes an invitation for the request's email, declining deletes the request. */
  decideAccessRequest(id: number, decision: "approve" | "decline"): Promise<AccessRequestDecision>;
  listServiceIntervals(): Promise<ServiceIntervalListResponse>;
  /** Sets the interval of one type (miles, months or both), replacing any it had. The name is matched ignoring letter case. */
  saveServiceInterval(interval: SaveServiceIntervalRequest): Promise<ServiceInterval>;
  /** Stops tracking a type. */
  deleteServiceInterval(id: number): Promise<void>;
  /** Every document attached to a service, oldest first (MIL-07). There are no file names: they are never kept. */
  listDocuments(): Promise<DocumentListResponse>;
  /** Attaches a photo or PDF to a service. The server checks the type from the file's own bytes, the 100 MB limit, the 10 per service and the 250 MB total per service. */
  uploadDocument(recordId: number, file: Blob): Promise<UploadDocumentResult>;
  /** Removes a document and its stored file for good. */
  deleteDocument(id: number): Promise<void>;
  /** Where to show or open a document. Undefined when the browser cannot open it (a PDF in the demo). */
  documentUrl(document: MaintenanceDocument): string | undefined;
  /** Where to save a copy of a document to the phone, under a made-up name (MIL-07). Undefined when the browser cannot (a PDF in the demo). */
  documentDownloadUrl(document: MaintenanceDocument): string | undefined;
}
