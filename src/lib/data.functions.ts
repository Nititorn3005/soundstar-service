import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  allowedNextStatuses,
  canRevertFromPendingReturn,
  generateJobNo,
  type ApplianceModel,
  type InventoryItem,
  type InventoryTx,
  type Profile,
  type RepairJob,
  type Role,
} from "./domain";
import {
  partsByJob,
  toCompany,
  toItem,
  toJob,
  toProfile,
  toTransactions,
} from "./server/mappers";
import { requireViewer } from "./server/session";
import {
  supabaseAdmin,
  supabaseAsUser,
  usernameToEmail,
} from "./server/supabase";
import { checkNewAccount } from "./validation";

type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };
type Row = Record<string, unknown>;

const fail = (error: string): Result<never> => ({ ok: false, error });
const dbError = "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่";
const OWNER_USERNAME = "nititorn01";
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL_JOB_STATUSES = new Set([
  "RECEIVED",
  "WAITING_ASSIGN",
  "ASSIGNED",
  "SCHEDULED",
  "IN_PROGRESS",
  "WAITING_PARTS",
  "WAITING_APPROVAL",
  "PENDING_RETURN",
  "COMPLETED",
  "CANCELLED",
]);

function normalizeNullableDateTime(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isOwnerRow(row: Row | null | undefined): boolean {
  if (!row) return false;
  if (typeof row.is_owner === "boolean") return row.is_owner;
  return String(row.username ?? "").trim().toLowerCase() === OWNER_USERNAME;
}

function hasCanApproveClose(row: Row | null | undefined, role?: Role): boolean {
  if (role === "ADMIN") return true;
  if (!row) return false;
  return Boolean(row.can_approve_close ?? row.can_approve);
}

function sortJobItems<T extends { created_at?: unknown; id?: unknown }>(
  items: T[] | null | undefined,
): T[] {
  if (!Array.isArray(items)) return [];
  return [...items].sort((a, b) => {
    const aTime = a.created_at
      ? Date.parse(String(a.created_at))
      : Number.MAX_SAFE_INTEGER;
    const bTime = b.created_at
      ? Date.parse(String(b.created_at))
      : Number.MAX_SAFE_INTEGER;
    if (aTime !== bTime) return aTime - bTime;
    return String(a.id ?? "").localeCompare(String(b.id ?? ""));
  });
}

const IGNORED_MODEL_VALUES = new Set(["", "-", "—", "ไม่ทราบ"]);

function normalizeModelKey(value: string): string {
  return value.trim().toLowerCase();
}

function escapeLike(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}

function toApplianceModel(r: Row): ApplianceModel {
  return {
    id: String(r.id),
    applianceType: String(r.appliance_type ?? ""),
    brand: String(r.brand ?? ""),
    model: String(r.model ?? ""),
    isActive: Boolean(r.is_active ?? true),
    createdAt: r.created_at ? String(r.created_at) : undefined,
  };
}

async function findExistingApplianceModel(
  admin: ReturnType<typeof supabaseAdmin>,
  applianceType: string,
  brand: string,
  model: string,
): Promise<Row | null> {
  const targetType = normalizeModelKey(applianceType);
  const targetBrand = normalizeModelKey(brand);
  const targetModel = normalizeModelKey(model);

  const { data: candidates, error } = await admin
    .from("appliance_models")
    .select("*")
    .ilike("appliance_type", escapeLike(applianceType))
    .ilike("brand", escapeLike(brand))
    .ilike("model", escapeLike(model))
    .limit(10);

  if (!error && Array.isArray(candidates)) {
    const exact = (candidates as Row[]).find(
      (r) =>
        normalizeModelKey(String(r.appliance_type ?? "")) === targetType &&
        normalizeModelKey(String(r.brand ?? "")) === targetBrand &&
        normalizeModelKey(String(r.model ?? "")) === targetModel,
    );
    if (exact) return exact;
  }

  const { data: allRows, error: allErr } = await admin
    .from("appliance_models")
    .select("*");
  if (allErr || !Array.isArray(allRows)) return null;

  return (
    (allRows as Row[]).find(
      (r) =>
        normalizeModelKey(String(r.appliance_type ?? "")) === targetType &&
        normalizeModelKey(String(r.brand ?? "")) === targetBrand &&
        normalizeModelKey(String(r.model ?? "")) === targetModel,
    ) ?? null
  );
}

async function autoSaveApplianceModels(
  admin: ReturnType<typeof supabaseAdmin>,
  profileId: string,
  entries: Array<{
    applianceType?: string | null;
    brand?: string | null;
    model?: string | null;
  }>,
): Promise<void> {
  const seen = new Set<string>();
  for (const entry of entries) {
    const applianceType = (entry.applianceType ?? "").trim();
    const brand = (entry.brand ?? "").trim();
    const model = (entry.model ?? "").trim();
    if (
      IGNORED_MODEL_VALUES.has(applianceType) ||
      IGNORED_MODEL_VALUES.has(brand) ||
      IGNORED_MODEL_VALUES.has(model)
    ) {
      continue;
    }

    const key = `${normalizeModelKey(applianceType)}\u0000${normalizeModelKey(brand)}\u0000${normalizeModelKey(model)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    try {
      const { error } = await admin.from("appliance_models").insert({
        appliance_type: applianceType,
        brand,
        model,
        is_active: true,
        created_by: profileId,
      });
      if (error && error.code !== "23505") {
        console.error("[autoSaveApplianceModels] insert error:", error);
      }
    } catch (error) {
      console.error("[autoSaveApplianceModels] catch:", error);
    }
  }
}

async function viewerWithRole(roles?: Role[]) {
  const viewer = await requireViewer();
  if (roles && !roles.includes(viewer.profile.role))
    throw new Error("ไม่มีสิทธิ์ดำเนินการ");
  return viewer;
}

async function loadJob(id: string): Promise<RepairJob | null> {
  const { data, error } = await supabaseAdmin()
    .from("repair_jobs")
    .select(
      "*, repair_job_history(*), repair_job_photos(id), repair_job_items(*)",
    )
    .order("created_at", { foreignTable: "repair_job_items", ascending: true })
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[loadJob] error:", error);
    throw new Error(dbError);
  }
  if (!data) return null;

  const row = data as Row;
  const normalizedJobRow: Row = {
    ...row,
    repair_job_items: sortJobItems(row.repair_job_items as Row[] | undefined),
  };

  const { data: txRows, error: txError } = await supabaseAdmin()
    .from("inventory_transactions")
    .select("*")
    .eq("job_id", id)
    .order("created_at");
  if (txError) throw new Error(dbError);
  const txs = toTransactions(txRows ?? [], []);
  return toJob(normalizedJobRow, partsByJob(txs).get(id) ?? []);
}

export const getAppData = createServerFn({ method: "GET" }).handler(
  async () => {
    const { profile } = await viewerWithRole();
    const admin = supabaseAdmin();
    const [
      companyResult,
      profilesResult,
      jobsResult,
      itemsResult,
      txResult,
      modelsResult,
    ] = await Promise.all([
      admin
        .from("companies")
        .select("*")
        .order("created_at")
        .limit(1)
        .maybeSingle(),
      admin
        .from("profiles")
        .select("*")
        .is("deleted_at", null)
        .order("full_name"),
      admin
        .from("repair_jobs")
        .select(
          "*, repair_job_history(*), repair_job_photos(id), repair_job_items(*)",
        )
        .order("created_at", {
          foreignTable: "repair_job_items",
          ascending: true,
        })
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      admin
        .from("inventory_items")
        .select("*")
        .is("deleted_at", null)
        .order("code"),
      admin
        .from("inventory_transactions")
        .select("*")
        .order("created_at", { ascending: false }),
      admin
        .from("appliance_models")
        .select("*")
        .eq("is_active", true)
        .order("brand")
        .order("model"),
    ]);

    const queryErrors = [
      companyResult.error && ["companies", companyResult.error],
      profilesResult.error && ["profiles", profilesResult.error],
      jobsResult.error && ["repair_jobs", jobsResult.error],
      itemsResult.error && ["inventory_items", itemsResult.error],
      txResult.error && ["inventory_transactions", txResult.error],
      modelsResult.error && ["appliance_models", modelsResult.error],
    ].filter(Boolean) as Array<[string, unknown]>;

    if (queryErrors.length > 0) {
      for (const [table, err] of queryErrors) {
        console.error(`[getAppData] ${table} error:`, err);
      }
      throw new Error(
        `โหลดข้อมูลระบบไม่สำเร็จ (${queryErrors.map(([t]) => t).join(", ")})`,
      );
    }

    const profiles: Profile[] = (profilesResult.data ?? []).map((r) => {
      const row = r as Row;
      const mapped = toProfile(r);
      const canApprove = Boolean(
        row.can_approve_close ??
          row.can_approve ??
          (mapped as Profile & { canApprove?: boolean }).canApprove,
      );
      const isOwner = isOwnerRow(row);
      return {
        ...mapped,
        canApprove,
        isOwner,
      } as Profile;
    });
    const currentUser = profiles.find((p) => p.id === profile.id) ?? profile;
    const items: InventoryItem[] = (itemsResult.data ?? []).map((r) =>
      toItem(r, profile.role === "ADMIN"),
    );
    const transactions: InventoryTx[] = toTransactions(
      txResult.data ?? [],
      itemsResult.data ?? [],
    );
    const jobRows =
      profile.role === "TECH"
        ? (jobsResult.data ?? []).filter((r) => r.technician_id === profile.id)
        : (jobsResult.data ?? []);
    const jobParts = partsByJob(transactions);
    const jobs = jobRows.map((r) => {
      const row = r as Row;
      return toJob(
        {
          ...row,
          repair_job_items: sortJobItems(
            row.repair_job_items as Row[] | undefined,
          ),
        },
        jobParts.get(r.id) ?? [],
      );
    });

    const applianceModels: ApplianceModel[] = (modelsResult.data ?? []).map(
      (r) => toApplianceModel(r as Row),
    );

    return {
      currentUser,
      company: toCompany(companyResult.data),
      profiles,
      jobs,
      inventory: items,
      transactions,
      applianceModels,
    };
  },
);

const warrantyStatusSchema = z
  .enum(["AUTO", "IN_WARRANTY", "OUT_OF_WARRANTY", "UNSPECIFIED"])
  .nullish();

const jobItemSchema = z.object({
  id: z.string().optional(),
  applianceType: z.string().trim().max(120).nullish(),
  machineType: z.string().trim().max(120).nullish(),
  brand: z.string().trim().max(120).nullish(),
  model: z.string().trim().max(120).nullish(),
  serialNumber: z.string().max(120).nullish(),
  serialNo: z.string().max(120).nullish(),
  purchaseDate: z.string().nullish(),
  warrantyStatus: warrantyStatusSchema,
  symptom: z.string().trim().max(2000).nullish(),
  details: z.string().max(5000).nullish(),
});

const jobInput = z.object({
  customerName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(40),
  contactName: z.string().max(200).nullish(),
  address: z.string().trim().min(1).max(1000),
  items: z.array(jobItemSchema).min(1).nullish(),
  machineType: z.string().max(120).nullish(),
  brand: z.string().max(120).nullish(),
  model: z.string().max(120).nullish(),
  serialNo: z.string().max(120).nullish(),
  symptom: z.string().max(2000).nullish(),
  details: z.string().max(5000).nullish(),
  technicianId: z.string().max(100).nullish(),
  appointmentAt: z.string().nullish(),
  urgency: z.string().nullish(),
  note: z.string().max(5000).nullish(),
  photos: z.number().int().min(0).max(6).nullish(),
});

export const createRepairJob = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(async ({ data }): Promise<Result<RepairJob>> => {
    try {
      const viewer = await viewerWithRole(["ADMIN", "FRONT", "RECEPTION"]);
      const { profile } = viewer;
      const techId = data.technicianId?.trim() || null;
      if (profile.role !== "ADMIN" && techId)
        return fail("เฉพาะผู้ดูแลระบบที่มอบหมายช่างได้");

      const admin = supabaseAdmin();
      const firstItem = data.items?.[0];
      const applianceType =
        (firstItem?.applianceType || firstItem?.machineType || data.machineType || "อื่นๆ").trim() || "อื่นๆ";
      const brand = (firstItem?.brand || data.brand || "-").trim() || "-";
      const model = (firstItem?.model || data.model || "").trim() || "-";
      const serialNumber =
        (firstItem?.serialNumber ?? firstItem?.serialNo ?? data.serialNo ?? "").trim() || null;
      const purchaseDate = (firstItem?.purchaseDate || "").trim() || null;
      const symptom = (firstItem?.symptom || data.symptom || "-").trim() || "-";
      const details = (firstItem?.details || data.details || "").trim() || null;

      const combinedNote =
        [
          data.note?.trim(),
          details ? `รายละเอียดเพิ่มเติม: ${details}` : null,
        ]
          .filter(Boolean)
          .join("\n") || null;

      const { data: existingJobs } = await admin
        .from("repair_jobs")
        .select("job_no");
      const mappedExisting = (existingJobs ?? []).map((r) => ({
        jobNo: r.job_no,
      })) as unknown as RepairJob[];
      const jobNo = generateJobNo(mappedExisting);

      const initialStatus = techId ? "ASSIGNED" : "WAITING_ASSIGN";
      const now = new Date().toISOString();

      const { data: createdJob, error: insertError } = await admin
        .from("repair_jobs")
        .insert({
          job_no: jobNo,
          customer_name: data.customerName,
          customer_phone: data.phone,
          contact_name: data.contactName?.trim() || null,
          customer_address: data.address,
          appliance_type: applianceType,
          brand,
          model,
          brand_model: `${brand} ${model}`.trim(),
          serial_number: serialNumber,
          purchase_date: purchaseDate,
          symptom,
          status: initialStatus,
          technician_id: techId,
          appointment_at: normalizeNullableDateTime(data.appointmentAt),
          urgency: data.urgency || "LOW",
          note: combinedNote,
          created_by: profile.id,
          history: [
            {
              id: crypto.randomUUID(),
              from: null,
              to: initialStatus,
              at: now,
              by: profile.id,
              note: "รับแจ้งงานซ่อมเข้าระบบ",
            },
          ],
        })
        .select("id")
        .single();

      if (insertError || !createdJob) {
        console.error("[createRepairJob] insertError:", insertError);
        return fail(insertError?.message || dbError);
      }

      if (data.items && data.items.length > 0) {
        const itemRows = data.items.map((item) => ({
          job_id: createdJob.id,
          appliance_type: (item.applianceType || item.machineType || "อื่นๆ").trim() || "อื่นๆ",
          brand: (item.brand || "-").trim() || "-",
          model: (item.model || "").trim() || "-",
          serial_number: (item.serialNumber ?? item.serialNo ?? "").trim() || null,
          purchase_date: (item.purchaseDate || "").trim() || null,
          symptom: (item.symptom || "-").trim() || "-",
          details: (item.details || "").trim() || null,
        }));
        const { error: itemInsertErr } = await admin
          .from("repair_job_items")
          .insert(itemRows);
        if (itemInsertErr) {
          console.error("[createRepairJob] itemInsertErr:", itemInsertErr);
          return fail(itemInsertErr.message || dbError);
        }
        await autoSaveApplianceModels(
          admin,
          profile.id,
          itemRows.map((row) => ({
            applianceType: row.appliance_type,
            brand: row.brand,
            model: row.model,
          })),
        );
      } else {
        await autoSaveApplianceModels(admin, profile.id, [
          { applianceType, brand, model },
        ]);
      }

      const job = await loadJob(createdJob.id);
      return job
        ? { ok: true, value: job }
        : fail("สร้างใบงานแล้วแต่โหลดข้อมูลไม่สำเร็จ");
    } catch (error) {
      console.error("[createRepairJob] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

const itemResultPatchSchema = z.object({
  id: z.string(),
  diagnosis: z.string().max(5000).nullish(),
  resolution: z.string().max(5000).nullish(),
  result: z.string().max(5000).nullish(),
});

const returnReasonSchema = z.enum(["REPAIR_DONE", "NOT_APPROVED"]).nullish();

const jobPatchSchema = z.object({
  customerName: z.string().max(200).nullish(),
  phone: z.string().max(40).nullish(),
  contactName: z.string().max(200).nullish(),
  address: z.string().max(1000).nullish(),
  urgency: z.string().nullish(),
  machineType: z.string().max(120).nullish(),
  brand: z.string().max(120).nullish(),
  model: z.string().max(120).nullish(),
  serialNo: z.string().max(120).nullish(),
  symptom: z.string().max(2000).nullish(),
  details: z.string().max(5000).nullish(),
  diagnosis: z.string().max(5000).nullish(),
  resolution: z.string().max(5000).nullish(),
  result: z.string().max(5000).nullish(),
  note: z.string().max(5000).nullish(),
  appointmentAt: z.string().nullable().optional(),
  returnAppointmentAt: z.string().nullable().optional(),
  return_appointment_at: z.string().nullable().optional(),
  returnAppointmentNote: z.string().max(1000).nullable().optional(),
  return_appointment_note: z.string().max(1000).nullable().optional(),
  repairApprovedAt: z.string().nullish(),
  repair_approved_at: z.string().nullish(),
  completionRequestedAt: z.string().nullable().optional(),
  completion_requested_at: z.string().nullable().optional(),
  returnReason: returnReasonSchema,
  return_reason: returnReasonSchema,
  itemResults: z.array(itemResultPatchSchema).nullish(),
  items: z.array(jobItemSchema).min(1).nullish(),
});

export const updateRepairJob = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid(), patch: jobPatchSchema }))
  .handler(async ({ data }): Promise<Result> => {
    try {
      const viewer = await viewerWithRole();
      const { profile } = viewer;
      const current = await loadJob(data.id);
      if (!current) return fail("ไม่พบใบงาน");

      const isOnlyCustomerEdit =
        data.patch.diagnosis === undefined &&
        data.patch.resolution === undefined &&
        data.patch.result === undefined &&
        data.patch.itemResults === undefined;

      if (
        (profile.role === "FRONT" || profile.role === "RECEPTION") &&
        !isOnlyCustomerEdit
      ) {
        return fail("ไม่มีสิทธิ์แก้ไขผลการซ่อม");
      }
      if (profile.role === "TECH" && current.technicianId !== profile.id)
        return fail("แก้ไขได้เฉพาะงานที่ได้รับมอบหมาย");

      const admin = supabaseAdmin();
      const { data: currentRow } = await admin
        .from("repair_jobs")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      const jobRow = (currentRow ?? {}) as Row;

      const dbPatch: Row = {};

      if (data.patch.customerName != null)
        dbPatch.customer_name = data.patch.customerName;
      if (data.patch.phone != null) dbPatch.customer_phone = data.patch.phone;
      if (data.patch.contactName !== undefined)
        dbPatch.contact_name = data.patch.contactName || null;
      if (data.patch.address != null)
        dbPatch.customer_address = data.patch.address;
      if (data.patch.urgency != null) dbPatch.urgency = data.patch.urgency;
      if (data.patch.machineType != null)
        dbPatch.appliance_type = data.patch.machineType;
      if (data.patch.brand != null) dbPatch.brand = data.patch.brand;
      if (data.patch.model !== undefined)
        dbPatch.model = data.patch.model || "-";
      if (data.patch.serialNo !== undefined)
        dbPatch.serial_number = data.patch.serialNo || null;
      if (data.patch.symptom != null) dbPatch.symptom = data.patch.symptom;
      if (data.patch.details !== undefined)
        dbPatch.details = data.patch.details || null;
      if (data.patch.diagnosis !== undefined)
        dbPatch.diagnosis = data.patch.diagnosis;
      if (data.patch.resolution !== undefined)
        dbPatch.resolution = data.patch.resolution;
      if (data.patch.result !== undefined) dbPatch.result = data.patch.result;
      if (data.patch.note !== undefined) dbPatch.note = data.patch.note;
      if (data.patch.appointmentAt !== undefined)
        dbPatch.appointment_at = normalizeNullableDateTime(data.patch.appointmentAt);

      const returnAppointmentAt =
        data.patch.returnAppointmentAt !== undefined
          ? data.patch.returnAppointmentAt
          : data.patch.return_appointment_at;
      if (
        returnAppointmentAt !== undefined &&
        "return_appointment_at" in jobRow
      ) {
        dbPatch.return_appointment_at =
          normalizeNullableDateTime(returnAppointmentAt);
      }

      const returnAppointmentNote =
        data.patch.returnAppointmentNote !== undefined
          ? data.patch.returnAppointmentNote
          : data.patch.return_appointment_note;
      if (
        returnAppointmentNote !== undefined &&
        "return_appointment_note" in jobRow
      ) {
        dbPatch.return_appointment_note =
          returnAppointmentNote?.trim() || null;
      }

      const approvedAt =
        data.patch.repairApprovedAt ?? data.patch.repair_approved_at;
      if (approvedAt !== undefined && "repair_approved_at" in jobRow) {
        dbPatch.repair_approved_at = approvedAt;
      }

      const completionRequestedAt =
        data.patch.completionRequestedAt !== undefined
          ? data.patch.completionRequestedAt
          : data.patch.completion_requested_at;
      if (
        completionRequestedAt !== undefined &&
        "completion_requested_at" in jobRow
      ) {
        dbPatch.completion_requested_at = completionRequestedAt;
      }

      const returnReason = data.patch.returnReason ?? data.patch.return_reason;
      if (returnReason !== undefined && "return_reason" in jobRow) {
        dbPatch.return_reason = returnReason;
      }

      const modelEntriesToSave: Array<{
        applianceType?: string | null;
        brand?: string | null;
        model?: string | null;
      }> = [];

      if (Array.isArray(data.patch.items) && data.patch.items.length > 0) {
        const normalizedItems = data.patch.items.map((it) => ({
          id: it.id,
          applianceType:
            (it.applianceType || it.machineType || "อื่นๆ").trim() || "อื่นๆ",
          brand: (it.brand || "-").trim() || "-",
          model: (it.model || "").trim() || "-",
          serialNumber:
            (it.serialNumber ?? it.serialNo ?? "").trim() || null,
          symptom: (it.symptom || "-").trim() || "-",
          details: (it.details || "").trim() || null,
        }));

        const first = normalizedItems[0];
        dbPatch.appliance_type = first.applianceType;
        dbPatch.brand = first.brand;
        dbPatch.model = first.model;
        dbPatch.brand_model = `${first.brand} ${first.model}`.trim();
        dbPatch.serial_number = first.serialNumber;
        dbPatch.symptom = first.symptom;
        dbPatch.details = first.details;

        const { data: existingRows, error: existingErr } = await admin
          .from("repair_job_items")
          .select("id")
          .eq("job_id", data.id);
        if (existingErr) return fail(existingErr.message || dbError);

        const existingIds = new Set(
          (existingRows ?? []).map((r) => String(r.id)),
        );
        const keepIds = new Set(
          normalizedItems
            .map((it) => it.id)
            .filter(
              (id): id is string =>
                Boolean(id && UUID_REGEX.test(id) && existingIds.has(id)),
            ),
        );

        for (const oldId of existingIds) {
          if (!keepIds.has(oldId)) {
            const { error: delErr } = await admin
              .from("repair_job_items")
              .delete()
              .eq("id", oldId)
              .eq("job_id", data.id);
            if (delErr) return fail(delErr.message || dbError);
          }
        }

        const toInsert: Row[] = [];
        for (let idx = 0; idx < normalizedItems.length; idx++) {
          const item = normalizedItems[idx];
          const itemFields = {
            appliance_type: item.applianceType,
            brand: item.brand,
            model: item.model,
            serial_number: item.serialNumber,
            symptom: item.symptom,
            details: item.details,
          };

          if (item.id && UUID_REGEX.test(item.id) && existingIds.has(item.id)) {
            const { error: updErr } = await admin
              .from("repair_job_items")
              .update(itemFields)
              .eq("id", item.id)
              .eq("job_id", data.id);
            if (updErr) return fail(updErr.message || dbError);
          } else {
            toInsert.push({
              job_id: data.id,
              ...itemFields,
              ...(existingIds.size === 0 && idx === 0
                ? {
                    diagnosis: current.diagnosis ?? null,
                    resolution: current.resolution ?? null,
                    result: current.result ?? null,
                  }
                : {}),
            });
          }
        }

        if (toInsert.length > 0) {
          const { error: insErr } = await admin
            .from("repair_job_items")
            .insert(toInsert);
          if (insErr) return fail(insErr.message || dbError);
        }

        for (const item of normalizedItems) {
          modelEntriesToSave.push({
            applianceType: item.applianceType,
            brand: item.brand,
            model: item.model,
          });
        }
      } else if (
        data.patch.machineType !== undefined ||
        data.patch.brand !== undefined ||
        data.patch.model !== undefined
      ) {
        modelEntriesToSave.push({
          applianceType: data.patch.machineType ?? current.machineType ?? "",
          brand: data.patch.brand ?? current.brand ?? "",
          model: data.patch.model ?? current.model ?? "",
        });
      }

      if (
        Array.isArray(data.patch.itemResults) &&
        data.patch.itemResults.length > 0
      ) {
        for (const itemRes of data.patch.itemResults) {
          if (!UUID_REGEX.test(itemRes.id)) {
            return fail(`รหัสรายการเครื่องไม่ถูกต้อง: ${itemRes.id}`);
          }
          const { data: updatedRows, error: itemErr } = await admin
            .from("repair_job_items")
            .update({
              diagnosis: itemRes.diagnosis ?? null,
              resolution: itemRes.resolution ?? null,
              result: itemRes.result ?? null,
            })
            .eq("id", itemRes.id)
            .eq("job_id", data.id)
            .select("id");
          if (itemErr) {
            console.error("[updateRepairJob] item update error:", itemErr);
            return fail(itemErr.message || dbError);
          }
          if (!updatedRows || updatedRows.length === 0) {
            return fail("ไม่พบรายการเครื่องที่ต้องการบันทึกผล");
          }
        }
      }

      if (Object.keys(dbPatch).length > 0) {
        const { error } = await admin
          .from("repair_jobs")
          .update(dbPatch)
          .eq("id", data.id);
        if (error) return fail(error.message || dbError);
      }

      if (modelEntriesToSave.length > 0) {
        await autoSaveApplianceModels(admin, profile.id, modelEntriesToSave);
      }

      return { ok: true, value: undefined };
    } catch (error) {
      console.error("[updateRepairJob] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const changeRepairJobStatus = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      to: z.enum([
        "RECEIVED",
        "WAITING_ASSIGN",
        "ASSIGNED",
        "SCHEDULED",
        "IN_PROGRESS",
        "WAITING_PARTS",
        "WAITING_APPROVAL",
        "PENDING_RETURN",
        "COMPLETED",
        "CANCELLED",
      ]),
      note: z.string().max(1000).nullish(),
    }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      const viewer = await viewerWithRole();
      const { profile } = viewer;
      const job = await loadJob(data.id);
      if (!job) return fail("ไม่พบใบงาน");
      if (profile.role === "TECH" && job.technicianId !== profile.id)
        return fail("เปลี่ยนสถานะได้เฉพาะงานที่ได้รับมอบหมาย");

      const admin = supabaseAdmin();
      const [{ data: currentJob }, { data: actorRow }] = await Promise.all([
        admin.from("repair_jobs").select("*").eq("id", data.id).single(),
        admin
          .from("profiles")
          .select("*")
          .eq("id", profile.id)
          .is("deleted_at", null)
          .maybeSingle(),
      ]);

      if (
        data.to === "COMPLETED" &&
        !hasCanApproveClose(actorRow as Row | null, profile.role)
      ) {
        return fail(
          "เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่อนุมัติปิดงานได้",
        );
      }

      const leavingPendingReturn =
        job.status === "PENDING_RETURN" && data.to !== "PENDING_RETURN";
      if (
        leavingPendingReturn &&
        data.to !== "COMPLETED" &&
        data.to !== "CANCELLED" &&
        !canRevertFromPendingReturn(profile.role)
      ) {
        return fail(
          "เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่ย้อนสถานะจากรอส่งเครื่องคืนได้",
        );
      }

      const isNoteOnlyLog = data.to === job.status && Boolean(data.note?.trim());
      const visitedStatuses = new Set<string>(
        (Array.isArray(job.history) ? job.history : [])
          .flatMap((h) => [h.from, h.to])
          .filter((s): s is string => Boolean(s)),
      );
      const isClosedJob = job.status === "CANCELLED";
      const isRevertToPrevious =
        !isClosedJob &&
        data.to !== job.status &&
        visitedStatuses.has(data.to) &&
        (job.status === "COMPLETED"
          ? profile.role === "ADMIN"
          : leavingPendingReturn
            ? canRevertFromPendingReturn(profile.role)
            : profile.role === "ADMIN" ||
              profile.role === "FRONT" ||
              job.technicianId === profile.id);

      const nextAllowed = (
        allowedNextStatuses as unknown as (
          s: string,
          role?: Role,
        ) => string[]
      )(job.status, profile.role);

      const canPickAnyStatus =
        profile.role === "ADMIN" ||
        profile.role === "FRONT" ||
        (profile.role === "TECH" && job.technicianId === profile.id);

      if (
        !isNoteOnlyLog &&
        !isRevertToPrevious &&
        !nextAllowed.includes(data.to) &&
        !(canPickAnyStatus && ALL_JOB_STATUSES.has(data.to))
      ) {
        return fail("ไม่สามารถเปลี่ยนเป็นสถานะนี้ได้");
      }

      const currentHistory = Array.isArray(currentJob?.history)
        ? currentJob.history
        : [];
      const now = new Date().toISOString();
      const trimmedNote = data.note ? data.note.trim() : null;

      const newHistoryItem = {
        id: crypto.randomUUID(),
        from: job.status,
        to: data.to,
        at: now,
        by: profile.id,
        note: trimmedNote,
      };

      const jobRow = (currentJob ?? {}) as Row;
      const updatePayload: Row = {
        status: data.to,
        history: [...currentHistory, newHistoryItem],
        updated_at: now,
      };

      if ("repair_approved_at" in jobRow) {
        if (data.to === "COMPLETED") {
          updatePayload.repair_approved_at = now;
        } else if (job.status === "COMPLETED") {
          updatePayload.repair_approved_at = null;
        }
      }

      if ("completion_requested_at" in jobRow) {
        if (data.to === "COMPLETED") {
          updatePayload.completion_requested_at = null;
        } else if (job.status === "COMPLETED") {
          updatePayload.completion_requested_at = null;
        }
      }

      const { error } = await admin
        .from("repair_jobs")
        .update(updatePayload)
        .eq("id", data.id);

      if (error) {
        console.error("[changeRepairJobStatus] update error:", error);
        return fail(error.message || dbError);
      }

      await admin
        .from("repair_job_history")
        .insert({
          job_id: data.id,
          from_status: job.status,
          to_status: data.to,
          changed_by: profile.id,
          note: trimmedNote,
          created_at: now,
        })
        .then(() => {})
        .catch(() => {});

      return { ok: true, value: undefined };
    } catch (error) {
      console.error("[changeRepairJobStatus] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const assignRepairTechnician = createServerFn({ method: "POST" })
  .validator(
    z.object({ id: z.string().uuid(), technicianId: z.string().uuid() }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      const viewer = await viewerWithRole(["ADMIN"]);
      const { error } = await supabaseAsUser(viewer.accessToken).rpc(
        "assign_repair_technician",
        {
          p_job_id: data.id,
          p_technician_id: data.technicianId,
        },
      );
      return error
        ? fail(error.message || dbError)
        : { ok: true, value: undefined };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const moveInventoryStock = createServerFn({ method: "POST" })
  .validator(
    z.object({
      partId: z.string().uuid(),
      type: z.enum(["IN", "OUT", "ADJUST"]),
      qty: z
        .number()
        .int()
        .refine((n) => n !== 0),
      jobId: z.string().uuid().nullish(),
      reference: z.string().max(200).nullish(),
      reason: z.string().max(1000).nullish(),
    }),
  )
  .handler(async ({ data }): Promise<Result<InventoryTx>> => {
    try {
      const viewer = await viewerWithRole();
      const { profile } = viewer;
      if (profile.role === "FRONT") return fail("ไม่มีสิทธิ์จัดการสต๊อก");
      if (profile.role === "TECH" && (data.type !== "OUT" || !data.jobId))
        return fail("ช่างเบิกอะไหล่ได้เท่านั้นและต้องระบุใบงาน");

      const admin = supabaseAdmin();
      const { data: item } = await admin
        .from("inventory_items")
        .select("*")
        .eq("id", data.partId)
        .single();

      if (!item) return fail("ไม่พบข้อมูลอะไหล่");

      const currentQty = Number(item.on_hand || 0);
      let newQty = currentQty;
      if (data.type === "IN") newQty += data.qty;
      else if (data.type === "OUT") newQty -= data.qty;
      else if (data.type === "ADJUST") newQty = data.qty;

      if (newQty < 0) return fail("จำนวนอะไหล่คงเหลือไม่เพียงพอ");

      const { error: stockUpdErr } = await admin
        .from("inventory_items")
        .update({ on_hand: newQty, updated_at: new Date().toISOString() })
        .eq("id", data.partId);
      if (stockUpdErr) {
        console.error("[moveInventoryStock] stock update error:", stockUpdErr);
        return fail(stockUpdErr.message || dbError);
      }

      const { data: tx, error: txError } = await admin
        .from("inventory_transactions")
        .insert({
          item_id: data.partId,
          type: data.type,
          qty: data.qty,
          job_id: data.jobId ?? null,
          reference: data.reference ?? null,
          reason: data.reason ?? null,
          created_by: profile.id,
        })
        .select()
        .single();

      if (txError || !tx) return fail(txError?.message || dbError);

      const mapped = toTransactions([tx], [item])[0];
      return {
        ok: true,
        value: { ...mapped, balanceAfter: newQty },
      };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const reverseInventoryTransaction = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      reason: z.string().trim().min(1).max(1000),
    }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      const viewer = await viewerWithRole(["ADMIN"]);
      const { error } = await supabaseAsUser(viewer.accessToken).rpc(
        "reverse_transaction",
        {
          p_transaction_id: data.id,
          p_reason: data.reason,
        },
      );
      return error
        ? fail(error.message || dbError)
        : { ok: true, value: undefined };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

const itemSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(200),
  category: z.string().max(120),
  compatible: z.string().max(300),
  unit: z.string().trim().min(1).max(40),
  minQty: z.number().min(0),
  cost: z.number().min(0),
  location: z.string().max(200),
  note: z.string().max(1000).nullish(),
});

export const saveInventoryItem = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }): Promise<Result> => {
    try {
      await viewerWithRole(["ADMIN"]);
      const values = {
        code: data.code,
        name: data.name,
        category: data.category,
        compatible: data.compatible,
        unit: data.unit,
        min_threshold: data.minQty,
        cost_price: data.cost,
        location: data.location,
        note: data.note ?? null,
      };
      const query = data.id
        ? supabaseAdmin()
            .from("inventory_items")
            .update(values)
            .eq("id", data.id)
        : supabaseAdmin().from("inventory_items").insert(values);
      const { error } = await query;
      return error
        ? fail(error.message || dbError)
        : { ok: true, value: undefined };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

const applianceModelSchema = z.object({
  applianceType: z.string().trim().min(1).max(120),
  brand: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(120),
});

export const saveApplianceModel = createServerFn({ method: "POST" })
  .validator(applianceModelSchema)
  .handler(async ({ data }): Promise<Result<ApplianceModel>> => {
    try {
      const { profile } = await viewerWithRole();
      const admin = supabaseAdmin();
      const applianceType = data.applianceType.trim();
      const brand = data.brand.trim();
      const model = data.model.trim();

      if (
        IGNORED_MODEL_VALUES.has(applianceType) ||
        IGNORED_MODEL_VALUES.has(brand) ||
        IGNORED_MODEL_VALUES.has(model)
      ) {
        return fail("กรุณาระบุประเภทเครื่อง ยี่ห้อ และรุ่นให้ถูกต้อง");
      }

      const { data: inserted, error: insErr } = await admin
        .from("appliance_models")
        .insert({
          appliance_type: applianceType,
          brand,
          model,
          is_active: true,
          created_by: profile.id,
        })
        .select("*")
        .single();

      if (!insErr && inserted) {
        return { ok: true, value: toApplianceModel(inserted as Row) };
      }

      if (insErr?.code === "23505") {
        const existing = await findExistingApplianceModel(
          admin,
          applianceType,
          brand,
          model,
        );
        if (!existing) {
          return fail("รุ่นนี้มีอยู่ในระบบแล้ว แต่ไม่สามารถดึงข้อมูลได้");
        }
        if (existing.is_active === false) {
          const { data: restored, error: updErr } = await admin
            .from("appliance_models")
            .update({ is_active: true })
            .eq("id", String(existing.id))
            .select("*")
            .single();
          if (updErr || !restored) {
            console.error("[saveApplianceModel] restore error:", updErr);
            return fail(updErr?.message || dbError);
          }
          return { ok: true, value: toApplianceModel(restored as Row) };
        }
        return { ok: true, value: toApplianceModel(existing) };
      }

      console.error("[saveApplianceModel] insert error:", insErr);
      return fail(insErr?.message || dbError);
    } catch (error) {
      console.error("[saveApplianceModel] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

const createUserSchema = z.object({
  fullName: z.string().max(120),
  username: z.string().max(64),
  role: z.enum(["ADMIN", "FRONT", "TECH"]),
  active: z.boolean(),
  phone: z.string().max(40).nullish(),
  password: z.string().max(200),
  confirm: z.string().max(200),
});

export const createStaffUser = createServerFn({ method: "POST" })
  .validator(createUserSchema)
  .handler(async ({ data }): Promise<Result<Profile>> => {
    try {
      await viewerWithRole(["ADMIN"]);
      const username = data.username.trim().toLowerCase();
      const fullName = data.fullName.trim();
      const errors = checkNewAccount({ ...data, username, fullName });
      const firstError = Object.values(errors)[0];
      if (firstError) return fail(firstError);
      const admin = supabaseAdmin();
      const created = await admin.auth.admin.createUser({
        email: usernameToEmail(username),
        password: data.password,
        email_confirm: true,
        user_metadata: { username, full_name: fullName },
      });
      if (created.error || !created.data.user)
        return fail("สร้างบัญชีไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้");
      const id = created.data.user.id;
      const { data: row, error } = await admin
        .from("profiles")
        .insert({
          id,
          username,
          full_name: fullName,
          role: data.role,
          is_active: data.active,
          phone: data.phone || null,
          must_change_password: false,
        })
        .select("*")
        .single();
      if (error || !row) {
        await admin.auth.admin.deleteUser(id).catch(() => {});
        return fail(
          error?.code === "23505" ? "ชื่อผู้ใช้นี้ถูกใช้แล้ว" : dbError,
        );
      }
      return { ok: true, value: toProfile(row) };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const updateStaffUser = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      patch: z.object({
        fullName: z.string().max(120).optional(),
        phone: z.string().max(40).nullish(),
        role: z.enum(["ADMIN", "FRONT", "TECH"]).optional(),
        active: z.boolean().optional(),
        canApprove: z.boolean().optional(),
      }),
    }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      const { profile: actor } = await viewerWithRole(["ADMIN"]);
      const admin = supabaseAdmin();

      const [{ data: actorRow }, { data: target, error: targetError }] =
        await Promise.all([
          admin
            .from("profiles")
            .select("*")
            .eq("id", actor.id)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("profiles")
            .select("*")
            .eq("id", data.id)
            .is("deleted_at", null)
            .maybeSingle(),
        ]);

      if (targetError || !target) return fail("ไม่พบผู้ใช้งาน");

      const actorIsOwner = isOwnerRow(actorRow as Row | null);
      const targetIsOwner = isOwnerRow(target as Row);

      if (
        data.id === actor.id &&
        (data.patch.role !== undefined || data.patch.active === false)
      ) {
        return fail("ไม่สามารถเปลี่ยนบทบาทหรือระงับบัญชีของตัวเองได้");
      }

      if (targetIsOwner && !actorIsOwner) {
        return fail(
          `เฉพาะเจ้าของระบบ (@${OWNER_USERNAME}) เท่านั้นที่แก้ไขบัญชีนี้ได้`,
        );
      }

      if (data.patch.canApprove !== undefined && !actorIsOwner) {
        return fail(
          `เฉพาะเจ้าของระบบ (@${OWNER_USERNAME}) เท่านั้นที่เปิด-ปิดสิทธิ์อนุมัติงานได้`,
        );
      }

      if (
        data.patch.role === "ADMIN" &&
        target.role !== "ADMIN" &&
        !actorIsOwner
      ) {
        return fail(
          `เฉพาะเจ้าของระบบ (@${OWNER_USERNAME}) เท่านั้นที่ตั้งบทบาทเป็นผู้ดูแลระบบได้`,
        );
      }

      if (
        target.role === "ADMIN" &&
        target.is_active &&
        ((data.patch.role && data.patch.role !== "ADMIN") ||
          data.patch.active === false)
      ) {
        if (targetIsOwner) {
          return fail("ไม่สามารถระงับหรือลดสิทธิ์บัญชีเจ้าของระบบได้");
        }
        const { count } = await admin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("role", "ADMIN")
          .eq("is_active", true)
          .is("deleted_at", null);
        if ((count ?? 0) <= 1) {
          return fail("ไม่สามารถลดจำนวนผู้ดูแลระบบคนสุดท้ายได้");
        }
      }

      const patch: Row = {};
      if (data.patch.fullName !== undefined) {
        patch.full_name = data.patch.fullName.trim();
      }
      if (data.patch.phone !== undefined) {
        patch.phone = data.patch.phone?.trim() || null;
      }
      if (data.patch.role !== undefined) patch.role = data.patch.role;
      if (data.patch.active !== undefined) patch.is_active = data.patch.active;
      if (data.patch.canApprove !== undefined) {
        const targetRow = target as Row;
        const approveCol =
          "can_approve_close" in targetRow
            ? "can_approve_close"
            : "can_approve" in targetRow
              ? "can_approve"
              : null;
        if (!approveCol) {
          return fail("ไม่พบคอลัมน์ can_approve_close ในตาราง profiles");
        }
        patch[approveCol] = data.patch.canApprove;
      }

      if (Object.keys(patch).length === 0) {
        return { ok: true, value: undefined };
      }

      const { error } = await admin
        .from("profiles")
        .update(patch)
        .eq("id", data.id);
      if (error) {
        console.error("[updateStaffUser] update error:", error);
        return fail(error.message || dbError);
      }

      if (data.patch.active !== undefined) {
        const banRes = await admin.auth.admin
          .updateUserById(data.id, {
            ban_duration: data.patch.active ? "none" : "876000h",
          })
          .catch(() => null);
        if (banRes?.error) {
          console.error("[updateStaffUser] auth ban sync error:", banRes.error);
        }
      }

      return { ok: true, value: undefined };
    } catch (error) {
      console.error("[updateStaffUser] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const deleteStaffUser = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }): Promise<Result> => {
    try {
      const { profile: actor } = await viewerWithRole(["ADMIN"]);
      if (data.id === actor.id) {
        return fail("ไม่สามารถลบบัญชีของตัวเองได้");
      }

      const admin = supabaseAdmin();
      const [{ data: actorRow }, { data: target, error: targetError }] =
        await Promise.all([
          admin
            .from("profiles")
            .select("*")
            .eq("id", actor.id)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("profiles")
            .select("*")
            .eq("id", data.id)
            .is("deleted_at", null)
            .maybeSingle(),
        ]);

      if (targetError || !target) return fail("ไม่พบผู้ใช้งาน");

      const actorIsOwner = isOwnerRow(actorRow as Row | null);
      const targetIsOwner = isOwnerRow(target as Row);

      if (!actorIsOwner) {
        return fail(
          `เฉพาะเจ้าของระบบ (@${OWNER_USERNAME}) เท่านั้นที่ลบผู้ใช้งานได้`,
        );
      }
      if (targetIsOwner) {
        return fail("ไม่สามารถลบบัญชีเจ้าของระบบได้");
      }

      if (target.role === "ADMIN" && target.is_active) {
        const { count } = await admin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("role", "ADMIN")
          .eq("is_active", true)
          .is("deleted_at", null);
        if ((count ?? 0) <= 1) {
          return fail("ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายได้");
        }
      }

      const targetRow = target as Row;
      const deletePatch: Row = {
        deleted_at: new Date().toISOString(),
        is_active: false,
      };
      if ("can_approve_close" in targetRow) {
        deletePatch.can_approve_close = false;
      } else if ("can_approve" in targetRow) {
        deletePatch.can_approve = false;
      }

      const { error } = await admin
        .from("profiles")
        .update(deletePatch)
        .eq("id", data.id);
      if (error) {
        console.error("[deleteStaffUser] error:", error);
        return fail(error.message || dbError);
      }

      const banRes = await admin.auth.admin
        .updateUserById(data.id, { ban_duration: "876000h" })
        .catch(() => null);
      if (banRes?.error) {
        console.error("[deleteStaffUser] auth ban error:", banRes.error);
      }

      return { ok: true, value: undefined };
    } catch (error) {
      console.error("[deleteStaffUser] catch:", error);
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const resetStaffPassword = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      password: z.string().max(200),
      confirm: z.string().max(200),
    }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      const { profile: actor } = await viewerWithRole(["ADMIN"]);
      if (data.id === actor.id)
        return fail("ไม่สามารถรีเซ็ตรหัสผ่านของตัวเองจากเมนูนี้ได้");

      const admin = supabaseAdmin();
      const [{ data: actorRow }, { data: target }] = await Promise.all([
        admin
          .from("profiles")
          .select("*")
          .eq("id", actor.id)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("profiles")
          .select("*")
          .eq("id", data.id)
          .is("deleted_at", null)
          .maybeSingle(),
      ]);
      if (!target) return fail("ไม่พบผู้ใช้งาน");
      if (isOwnerRow(target as Row) && !isOwnerRow(actorRow as Row | null)) {
        return fail(
          `เฉพาะเจ้าของระบบ (@${OWNER_USERNAME}) เท่านั้นที่รีเซ็ตรหัสผ่านบัญชีนี้ได้`,
        );
      }

      const errors = checkNewAccount({
        fullName: "ผู้ใช้",
        username: "validuser",
        password: data.password,
        confirm: data.confirm,
      });
      if (errors.password || errors.confirm)
        return fail(errors.password ?? errors.confirm ?? "");
      const { error } = await admin.auth.admin.updateUserById(data.id, {
        password: data.password,
        user_metadata: { must_change_password: true },
      });
      if (error) return fail(dbError);
      await admin
        .from("profiles")
        .update({ must_change_password: true })
        .eq("id", data.id);
      return { ok: true, value: undefined };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });

export const saveCompany = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      nameTh: z.string().trim().min(1).max(200),
      nameEn: z.string().max(200),
      address: z.string().trim().min(1).max(1000),
      phones: z.string().trim().min(1).max(200),
      taxId: z.string().max(40).nullish(),
    }),
  )
  .handler(async ({ data }): Promise<Result> => {
    try {
      await viewerWithRole(["ADMIN"]);
      const admin = supabaseAdmin();
      const values = {
        name: data.nameTh,
        name_en: data.nameEn,
        address: data.address,
        phone: data.phones,
        tax_id: data.taxId ?? null,
      };
      const result = data.id
        ? await admin.from("companies").update(values).eq("id", data.id)
        : await admin.from("companies").insert(values);
      if (result.error) return fail(result.error.message || dbError);
      return { ok: true, value: undefined };
    } catch (error) {
      return fail(error instanceof Error ? error.message : dbError);
    }
  });
