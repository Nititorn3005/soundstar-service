import * as React from "react";
import { toast } from "sonner";

import {
  getAppData,
  createRepairJob,
  updateRepairJob,
  changeRepairJobStatus,
  assignRepairTechnician,
  moveInventoryStock,
  reverseInventoryTransaction,
  saveInventoryItem,
  saveApplianceModel,
  createStaffUser,
  updateStaffUser,
  deleteStaffUser,
  resetStaffPassword,
  saveCompany,
} from "./data.functions";
import { getPublicCompany, login, logout } from "./auth.functions";
import type {
  ApplianceModel,
  Company,
  InventoryItem,
  InventoryTx,
  JobStatus,
  Profile,
  RepairJob,
} from "./domain";

type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };
type NewUserInput = Omit<Profile, "id" | "createdAt"> & {
  password: string;
  confirm: string;
};

type NewJobInput = Omit<
  RepairJob,
  "id" | "jobNo" | "receivedAt" | "history" | "parts" | "status" | "receivedBy"
>;

type StockMoveInput = {
  partId: string;
  type: "IN" | "OUT" | "ADJUST";
  qty: number;
  jobId?: string;
  reference?: string;
  reason?: string;
  note?: string;
};

type RefreshOptions = {
  silent?: boolean;
};

type JobCompletionPatch = Partial<RepairJob> & {
  completionRequestedAt?: string | null;
  completion_requested_at?: string | null;
  items?: Array<Record<string, unknown>>;
  itemResults?: Array<Record<string, unknown>>;
  machineType?: string;
  brand?: string;
  model?: string;
  symptom?: string;
  serialNo?: string | null;
};

type AppStore = {
  currentUser: Profile | null;
  loading: boolean;
  loadError: string;
  company: Company;
  profiles: Profile[];
  jobs: RepairJob[];
  inventory: InventoryItem[];
  transactions: InventoryTx[];
  applianceModels: ApplianceModel[];
  signIn: (username: string, password: string) => Promise<Result<Profile>>;
  signOut: () => Promise<void>;
  refresh: (options?: RefreshOptions) => Promise<boolean>;
  createJob: (input: NewJobInput) => Promise<Result<RepairJob>>;
  updateJob: (id: string, patch: JobCompletionPatch) => Promise<Result>;
  changeStatus: (id: string, to: JobStatus, note?: string) => Promise<Result>;
  assignTechnician: (id: string, technicianId: string) => Promise<Result>;
  moveStock: (input: StockMoveInput) => Promise<Result<InventoryTx>>;
  reverseTx: (txId: string, reason: string) => Promise<Result>;
  saveItem: (
    item: Omit<InventoryItem, "id"> & { id?: string },
  ) => Promise<Result>;
  saveModel: (input: {
    applianceType: string;
    brand: string;
    model: string;
  }) => Promise<Result<ApplianceModel>>;
  createUser: (input: NewUserInput) => Promise<Result<Profile>>;
  updateUser: (
    id: string,
    patch: Partial<Profile> & { canApprove?: boolean },
  ) => Promise<Result>;
  deleteUser: (id: string) => Promise<Result>;
  resetUserPassword: (
    id: string,
    password: string,
    confirm: string,
  ) => Promise<Result>;
  updateCompany: (c: Company) => Promise<Result>;
  profileName: (id?: string) => string;
};

const Ctx = React.createContext<AppStore | null>(null);
const fail = (error: string) => ({ ok: false as const, error });

function sortApplianceModels(list: ApplianceModel[]): ApplianceModel[] {
  return [...list]
    .filter((m) => m.isActive !== false)
    .sort((a, b) => {
      const brandCmp = a.brand.localeCompare(b.brand, "th", { sensitivity: "base" });
      if (brandCmp !== 0) return brandCmp;
      return a.model.localeCompare(b.model, "th", { sensitivity: "base" });
    });
}

function normalizeCompany(raw?: Partial<Company> | null): Company {
  const phones = raw?.phones ?? raw?.phone ?? "";
  const phone = raw?.phone ?? raw?.phones ?? "";
  return {
    ...(raw ?? {}),
    nameTh: raw?.nameTh ?? "",
    nameEn: raw?.nameEn ?? "",
    address: raw?.address ?? "",
    phone,
    phones,
  } as Company;
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = React.useState<Profile | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");
  const [company, setCompany] = React.useState<Company>(() => normalizeCompany(null));
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [jobs, setJobs] = React.useState<RepairJob[]>([]);
  const [inventory, setInventory] = React.useState<InventoryItem[]>([]);
  const [transactions, setTransactions] = React.useState<InventoryTx[]>([]);
  const [applianceModels, setApplianceModels] = React.useState<ApplianceModel[]>([]);

  const refreshSeqRef = React.useRef(0);
  const mountedRef = React.useRef(true);
  const stateRef = React.useRef({
    currentUser,
    company,
    profiles,
    jobs,
    inventory,
  });

  stateRef.current = { currentUser, company, profiles, jobs, inventory };

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = React.useCallback(async (options?: RefreshOptions): Promise<boolean> => {
    const silent = Boolean(options?.silent);
    const seq = ++refreshSeqRef.current;
    try {
      const data = await getAppData();
      if (!mountedRef.current || seq !== refreshSeqRef.current) return true;
      setCurrentUser(data.currentUser);
      setCompany(normalizeCompany(data.company));
      setProfiles(data.profiles);
      setJobs(data.jobs);
      setInventory(data.inventory);
      setTransactions(data.transactions);
      setApplianceModels(sortApplianceModels(data.applianceModels ?? []));
      setLoadError("");
      return true;
    } catch (error) {
      console.error("[store.refresh] error:", error);
      if (!mountedRef.current || seq !== refreshSeqRef.current) return false;
      if (!silent) {
        const publicCompany = await getPublicCompany().catch(() => null);
        if (publicCompany && mountedRef.current) {
          setCompany(normalizeCompany(publicCompany));
        }
        setLoadError("โหลดข้อมูลระบบไม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้ง");
      }
      return false;
    } finally {
      if (mountedRef.current && seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);

  async function mutate<T>(
    request: () => Promise<Result<T>>,
  ): Promise<Result<T>> {
    try {
      const result = await request();
      if (result.ok) {
        await refresh({ silent: true });
      } else {
        toast.error(result.error || "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      }
      return result;
    } catch (error) {
      console.error("[store.mutate] error:", error);
      const err = "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
      toast.error(err);
      return fail(err);
    }
  }

  const store: AppStore = {
    currentUser,
    loading,
    loadError,
    company,
    profiles,
    jobs,
    inventory,
    transactions,
    applianceModels,

    async signIn(username, password) {
      try {
        const result = await login({ data: { username, password } });
        if (!result.ok) return result;
        setCurrentUser(result.value);
        await refresh({ silent: true });
        return result;
      } catch {
        return fail("เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
      }
    },

    async signOut() {
      refreshSeqRef.current += 1;
      await logout().catch(() => {});
      setCurrentUser(null);
      setProfiles([]);
      setJobs([]);
      setInventory([]);
      setTransactions([]);
      setApplianceModels([]);
      setLoadError("");
    },

    refresh,

    createJob(input) {
      return mutate(() => createRepairJob({ data: input }));
    },

    async updateJob(id, patch) {
      const oldJobs = stateRef.current.jobs;
      const now = new Date().toISOString();
      const normalizedPatch: JobCompletionPatch & Record<string, unknown> = {
        ...patch,
      };
      if (patch.returnReason && !normalizedPatch.return_reason) {
        normalizedPatch.return_reason = patch.returnReason;
      }
      if (patch.repairApprovedAt && !normalizedPatch.repair_approved_at) {
        normalizedPatch.repair_approved_at = patch.repairApprovedAt;
      }
      if (patch.completionRequestedAt !== undefined && patch.completion_requested_at === undefined) {
        normalizedPatch.completion_requested_at = patch.completionRequestedAt;
      } else if (patch.completion_requested_at !== undefined && patch.completionRequestedAt === undefined) {
        normalizedPatch.completionRequestedAt = patch.completion_requested_at;
      }

      const rawItems = Array.isArray(normalizedPatch.items)
        ? (normalizedPatch.items as Array<Record<string, unknown>>)
        : null;
      if (rawItems && rawItems.length > 0) {
        const first = rawItems[0];
        if (normalizedPatch.machineType === undefined && first.machineType !== undefined) {
          normalizedPatch.machineType = String(first.machineType);
        }
        if (normalizedPatch.brand === undefined && first.brand !== undefined) {
          normalizedPatch.brand = String(first.brand);
        }
        if (normalizedPatch.model === undefined && first.model !== undefined) {
          normalizedPatch.model = String(first.model);
        }
        if (normalizedPatch.symptom === undefined && first.symptom !== undefined) {
          normalizedPatch.symptom = String(first.symptom);
        }
        if (normalizedPatch.serialNo === undefined && first.serialNo !== undefined) {
          normalizedPatch.serialNo = first.serialNo ? String(first.serialNo) : null;
        }
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.id === id ? ({ ...j, ...normalizedPatch, updatedAt: now } as RepairJob) : j,
        ),
      );

      try {
        const result = await updateRepairJob({
          data: { id, patch: normalizedPatch as Partial<RepairJob> },
        });
        if (!result.ok) {
          setJobs(oldJobs);
          toast.error(result.error || "บันทึกข้อมูลไม่สำเร็จ");
          return result;
        }
        toast.success("บันทึกผลเรียบร้อยแล้ว");
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[updateJob] error:", error);
        setJobs(oldJobs);
        const err = "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
        toast.error(err);
        return fail(err);
      }
    },

    async changeStatus(id, to, note) {
      const oldJobs = stateRef.current.jobs;
      const targetJob = oldJobs.find((j) => j.id === id);
      const actorId = stateRef.current.currentUser?.id ?? "";
      const now = new Date().toISOString();

      setJobs((prev) =>
        prev.map((job) => {
          if (job.id !== id) return job;
          const currentHistory = Array.isArray(job.history) ? job.history : [];
          const newHistoryItem = {
            id: crypto.randomUUID(),
            from: job.status,
            to,
            at: now,
            by: actorId,
            note: note ? note.trim() : null,
          };
          const completionPatch =
            to === "COMPLETED"
              ? { completionRequestedAt: null, completion_requested_at: null }
              : {};
          return {
            ...job,
            ...completionPatch,
            status: to,
            history: [...currentHistory, newHistoryItem],
            updatedAt: now,
          } as RepairJob;
        }),
      );

      try {
        const result = await changeRepairJobStatus({ data: { id, to, note } });
        if (!result.ok) {
          setJobs(oldJobs);
          toast.error(result.error || "เปลี่ยนสถานะไม่สำเร็จ");
          return result;
        }

        if (to === "COMPLETED" && targetJob) {
          if (targetJob.parts && targetJob.parts.length > 0) {
            const invList = stateRef.current.inventory;
            const summary = targetJob.parts
              .map((p) => {
                const inv = invList.find((x) => x.id === p.partId);
                return `${inv?.name || "อะไหล่"} ×${p.qty}`;
              })
              .join(", ");
            toast.info(`สรุปอะไหล่ที่ตัดสต๊อกในใบงาน ${targetJob.jobNo}: ${summary}`);
          } else {
            toast.warning(`ใบงาน ${targetJob.jobNo} ปิดงานโดยไม่มีรายการเบิกอะไหล่`);
          }
        }

        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[changeStatus] error:", error);
        setJobs(oldJobs);
        const errMsg = "เปลี่ยนสถานะไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
        toast.error(errMsg);
        return fail(errMsg);
      }
    },

    async assignTechnician(id, technicianId) {
      const oldJobs = stateRef.current.jobs;

      setJobs((prev) =>
        prev.map((j) =>
          j.id === id ? ({ ...j, technicianId, updatedAt: new Date().toISOString() } as RepairJob) : j,
        ),
      );

      try {
        const result = await assignRepairTechnician({ data: { id, technicianId } });
        if (!result.ok) {
          setJobs(oldJobs);
          toast.error(result.error || "มอบหมายช่างไม่สำเร็จ");
          return result;
        }
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[assignTechnician] error:", error);
        setJobs(oldJobs);
        const errMsg = "มอบหมายช่างไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
        toast.error(errMsg);
        return fail(errMsg);
      }
    },

    async moveStock(input) {
      const oldInventory = stateRef.current.inventory;
      const oldJobs = stateRef.current.jobs;
      const targetItem = oldInventory.find((item) => item.id === input.partId);
      const actorId = stateRef.current.currentUser?.id ?? "";
      const now = new Date().toISOString();

      setInventory((prev) =>
        prev.map((item) => {
          if (item.id !== input.partId) return item;
          const current = item.onHand ?? item.qty ?? 0;
          const nextQty =
            input.type === "ADJUST"
              ? Math.max(0, input.qty)
              : Math.max(0, current + (input.type === "IN" ? input.qty : -input.qty));
          return { ...item, onHand: nextQty, qty: nextQty } as InventoryItem;
        }),
      );

      if (input.jobId) {
        setJobs((prev) =>
          prev.map((job) => {
            if (job.id !== input.jobId) return job;
            const currentParts = Array.isArray(job.parts) ? [...job.parts] : [];
            if (input.type === "OUT") {
              currentParts.push({
                partId: input.partId,
                qty: input.qty,
                at: now,
                by: actorId,
              });
            } else if (input.type === "IN") {
              const idx = currentParts.findIndex((p) => p.partId === input.partId && p.qty === input.qty);
              if (idx !== -1) currentParts.splice(idx, 1);
            }
            return { ...job, parts: currentParts, updatedAt: now } as RepairJob;
          }),
        );
      }

      try {
        const result = await moveInventoryStock({ data: input });
        if (!result.ok) {
          setInventory(oldInventory);
          setJobs(oldJobs);
          toast.error(result.error || "เบิก/ปรับสต๊อกไม่สำเร็จ");
          return result;
        }

        if (targetItem && input.type !== "IN") {
          const threshold =
            (targetItem as InventoryItem & { minStock?: number; reorderPoint?: number }).minStock ??
            (targetItem as InventoryItem & { minStock?: number; reorderPoint?: number }).reorderPoint ??
            targetItem.minQty ??
            2;
          const remaining = result.value.balanceAfter;
          if (remaining === 0) {
            toast.error(`⚠️ อะไหล่หมดสต๊อก: ${targetItem.name} (${targetItem.code}) คงเหลือ 0 ${targetItem.unit}`);
          } else if (remaining <= threshold) {
            toast.warning(`⚠️ อะไหล่ใกล้หมด: ${targetItem.name} (${targetItem.code}) คงเหลือ ${remaining} ${targetItem.unit}`);
          }
        }

        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[moveStock] error:", error);
        setInventory(oldInventory);
        setJobs(oldJobs);
        const errMsg = "เบิก/ปรับสต๊อกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
        toast.error(errMsg);
        return fail(errMsg);
      }
    },

    reverseTx(txId, reason) {
      return mutate(() =>
        reverseInventoryTransaction({ data: { id: txId, reason } }),
      );
    },

    async saveItem(item) {
      const oldInventory = stateRef.current.inventory;
      if (item.id) {
        setInventory((prev) =>
          prev.map((x) => (x.id === item.id ? ({ ...x, ...item } as InventoryItem) : x)),
        );
      }
      try {
        const result = await saveInventoryItem({ data: item });
        if (!result.ok) {
          setInventory(oldInventory);
          toast.error(result.error || "บันทึกข้อมูลอะไหล่ไม่สำเร็จ");
          return result;
        }
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[saveItem] error:", error);
        setInventory(oldInventory);
        const err = "บันทึกข้อมูลอะไหล่ไม่สำเร็จ";
        toast.error(err);
        return fail(err);
      }
    },

    async saveModel(input) {
      try {
        const result = await saveApplianceModel({ data: input });
        if (!result.ok) {
          toast.error(result.error || "บันทึกรุ่นเครื่องไม่สำเร็จ");
          return result;
        }
        const saved = result.value;
        setApplianceModels((prev) => {
          const exists = prev.some((m) => m.id === saved.id);
          const next = exists
            ? prev.map((m) => (m.id === saved.id ? saved : m))
            : [...prev, saved];
          return sortApplianceModels(next);
        });
        toast.success(`บันทึกรุ่น ${saved.brand} ${saved.model} เข้าระบบแล้ว`);
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[saveModel] error:", error);
        const err = "บันทึกรุ่นเครื่องไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
        toast.error(err);
        return fail(err);
      }
    },

    createUser(input) {
      return mutate(() => createStaffUser({ data: input }));
    },

    async updateUser(id, patch) {
      const oldProfiles = stateRef.current.profiles;
      setProfiles((prev) =>
        prev.map((p) => (p.id === id ? ({ ...p, ...patch } as Profile) : p)),
      );
      try {
        const result = await updateStaffUser({ data: { id, patch } });
        if (!result.ok) {
          setProfiles(oldProfiles);
          toast.error(result.error || "อัปเดตผู้ใช้งานไม่สำเร็จ");
          return result;
        }
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[updateUser] error:", error);
        setProfiles(oldProfiles);
        const err = "อัปเดตผู้ใช้งานไม่สำเร็จ";
        toast.error(err);
        return fail(err);
      }
    },

    async deleteUser(id) {
      const oldProfiles = stateRef.current.profiles;
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      try {
        const result = await deleteStaffUser({ data: { id } });
        if (!result.ok) {
          setProfiles(oldProfiles);
          toast.error(result.error || "ลบผู้ใช้งานไม่สำเร็จ");
          return result;
        }
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[deleteUser] error:", error);
        setProfiles(oldProfiles);
        const err = "ลบผู้ใช้งานไม่สำเร็จ";
        toast.error(err);
        return fail(err);
      }
    },

    resetUserPassword(id, password, confirm) {
      return mutate(() =>
        resetStaffPassword({ data: { id, password, confirm } }),
      );
    },

    async updateCompany(c) {
      const oldCompany = stateRef.current.company;
      const normalized = normalizeCompany(c);
      setCompany(normalized);
      try {
        const result = await saveCompany({
          data: { ...normalized, id: oldCompany.id },
        });
        if (!result.ok) {
          setCompany(oldCompany);
          toast.error(result.error || "บันทึกข้อมูลบริษัทไม่สำเร็จ");
          return result;
        }
        await refresh({ silent: true });
        return result;
      } catch (error) {
        console.error("[updateCompany] error:", error);
        setCompany(oldCompany);
        const err = "บันทึกข้อมูลบริษัทไม่สำเร็จ";
        toast.error(err);
        return fail(err);
      }
    },

    profileName(id) {
      return stateRef.current.profiles.find((p) => p.id === id)?.fullName ?? "—";
    },
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useAppStore() {
  const s = React.useContext(Ctx);
  if (!s) throw new Error("useAppStore must be used inside AppStoreProvider");
  return s;
}
