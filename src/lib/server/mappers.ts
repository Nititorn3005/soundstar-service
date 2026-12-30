// Map Supabase rows to the domain types the UI uses (src/lib/domain.ts).
import type {
  Company,
  InventoryItem,
  InventoryTx,
  JobHistoryEntry as JobHistory,
  JobPartUsage as JobPart,
  JobStatus,
  Profile,
  RepairJob,
  ReturnReason,
  Role,
  TransactionType as TxType,
  UrgencyLevel as Urgency,
} from '../domain'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

const str = (v: unknown) => (v == null ? undefined : String(v))
const cleanNote = (v: unknown) => {
  const s = str(v)?.trim()
  return s && s !== '-' ? s : undefined
}

function parseTimestamp(v: unknown): number {
  if (!v) return Number.MAX_SAFE_INTEGER
  const ms = Date.parse(String(v))
  return Number.isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms
}

function toReturnReason(v: unknown): ReturnReason | undefined {
  const s = String(v ?? '').trim().toUpperCase()
  if (s === 'REPAIR_DONE' || s === 'COMPLETED') return 'REPAIR_DONE'
  if (s === 'NOT_APPROVED' || s === 'REJECTED') return 'NOT_APPROVED'
  return undefined
}

export type WarrantyStatus = 'AUTO' | 'IN_WARRANTY' | 'OUT_OF_WARRANTY' | 'UNSPECIFIED'

const VALID_WARRANTY_STATUS = new Set<WarrantyStatus>([
  'AUTO',
  'IN_WARRANTY',
  'OUT_OF_WARRANTY',
  'UNSPECIFIED',
])

function toWarrantyStatus(v: unknown): WarrantyStatus {
  const s = String(v ?? '').trim().toUpperCase() as WarrantyStatus
  return VALID_WARRANTY_STATUS.has(s) ? s : 'AUTO'
}

export function toStatus(s: unknown): JobStatus {
  // DELIVERED exists in the database enum; the UI treats it as completed.
  if (s === 'DELIVERED') return 'COMPLETED'
  return s as JobStatus
}

export function toProfile(r: Row): Profile {
  return {
    id: r.id,
    fullName: r.full_name,
    username: r.username,
    role: r.role as Role,
    active: !!r.is_active && !r.deleted_at,
    phone: str(r.phone) || undefined,
    createdAt: r.created_at,
    mustChangePassword: !!r.must_change_password,
  } as Profile
}

export function toCompany(r: Row | null | undefined): Company {
  const phones = r?.phone ?? ''
  return {
    id: r?.id,
    nameTh: r?.name ?? 'บริษัท หาดใหญ่ซาวด์สตาร์ จำกัด',
    nameEn: r?.name_en ?? 'Hatyai Soundstar Co., Ltd.',
    address: r?.address ?? '',
    phone: phones,
    phones,
    taxId: str(r?.tax_id) || undefined,
  } as Company
}

export function toItem(r: Row, showCost: boolean): InventoryItem {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category ?? '',
    compatible: r.compatible ?? '',
    unit: r.unit,
    qty: Number(r.on_hand ?? 0),
    onHand: Number(r.on_hand ?? 0),
    minQty: Number(r.min_threshold ?? 0),
    price: showCost ? Number(r.cost_price ?? 0) : 0,
    cost: showCost ? Number(r.cost_price ?? 0) : 0,
    location: r.location ?? '',
    note: str(r.note) || undefined,
  }
}

const TX_TYPE: Record<string, TxType> = {
  IN: 'IN',
  OUT: 'OUT',
  ADJUST: 'ADJUST',
  REVERSAL: 'ADJUST',
  REVERSE: 'ADJUST',
}

/**
 * Transactions newest first. The signed delta is normalised by type (IN adds,
 * OUT removes, ADJUST keeps its sign, REVERSAL negates the original), and the
 * running balance is rebuilt backwards from each item's current on-hand.
 */
export function toTransactions(rows: Row[], items: Row[]): InventoryTx[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const delta = (r: Row, depth = 0): number => {
    const q = Number(r.qty)
    const rawType = String(r.type ?? '').toUpperCase()
    if (rawType === 'IN') return Math.abs(q)
    if (rawType === 'OUT') return -Math.abs(q)
    if ((rawType === 'REVERSAL' || rawType === 'REVERSE') && r.reverses_id && depth < 4) {
      const orig = byId.get(r.reverses_id)
      if (orig) return -delta(orig, depth + 1)
    }
    return q
  }
  const balance = new Map(items.map((i) => [i.id, Number(i.on_hand ?? 0)]))
  return rows.map((r) => {
    const rawType = String(r.type ?? '').toUpperCase()
    const type: TxType = TX_TYPE[rawType] ?? 'ADJUST'
    const d = delta(r)
    const after = balance.get(r.item_id) ?? 0
    balance.set(r.item_id, after - d)
    const note = str(r.note ?? r.reason ?? r.reference) || undefined
    return {
      id: r.id,
      at: r.created_at,
      type,
      partId: r.item_id,
      qty: d,
      balanceAfter: after,
      by: r.created_by,
      jobId: str(r.job_id),
      reference: type === 'IN' ? note : str(r.reference) || undefined,
      reason: type === 'IN' ? undefined : note,
      reversesId: str(r.reverses_id),
    }
  })
}

/** Parts used on each job: OUT transactions tied to the job that were not reversed. */
export function partsByJob(txs: InventoryTx[]): Map<string, JobPart[]> {
  const reversed = new Set(txs.filter((t) => t.reversesId).map((t) => t.reversesId))
  const out = new Map<string, JobPart[]>()
  for (const t of [...txs].reverse()) {
    if (t.type !== 'OUT' || !t.jobId || reversed.has(t.id)) continue
    const list = out.get(t.jobId) ?? []
    list.push({ partId: t.partId, qty: -t.qty, at: t.at, by: t.by })
    out.set(t.jobId, list)
  }
  return out
}

function splitBrandModel(r: Row) {
  if (r.brand || r.model) return { brand: r.brand ?? '', model: r.model ?? '' }
  const bm = String(r.brand_model ?? '').trim()
  const i = bm.indexOf(' ')
  return i < 0 ? { brand: bm, model: '' } : { brand: bm.slice(0, i), model: bm.slice(i + 1) }
}

function mergeJobHistory(r: Row): JobHistory[] {
  const tableHistory: JobHistory[] = ((r.repair_job_history ?? []) as Row[]).map((h) => ({
    id: String(h.id ?? crypto.randomUUID()),
    at: String(h.created_at ?? r.created_at),
    by: String(h.created_by ?? r.created_by ?? ''),
    from: h.from_status ? toStatus(h.from_status) : null,
    to: toStatus(h.to_status),
    note: str(h.note) || undefined,
  }))

  const jsonHistory: JobHistory[] = (Array.isArray(r.history) ? (r.history as Row[]) : []).map((h) => ({
    id: String(h.id ?? crypto.randomUUID()),
    at: String(h.at ?? h.created_at ?? r.created_at),
    by: String(h.by ?? h.created_by ?? r.created_by ?? ''),
    from: h.from ? toStatus(h.from) : h.from_status ? toStatus(h.from_status) : null,
    to: toStatus(h.to ?? h.to_status ?? r.status),
    note: str(h.note) || undefined,
  }))

  const seen = new Set<string>()
  return [...tableHistory, ...jsonHistory]
    .filter((item) => {
      const key = item.id || `${item.at}-${item.to}-${item.note ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => {
      const diff = parseTimestamp(a.at) - parseTimestamp(b.at)
      if (diff !== 0) return diff
      return a.id.localeCompare(b.id)
    })
}

function mapJobItems(r: Row, baseBm: { brand: string; model: string }) {
  const rawItems = Array.isArray(r.repair_job_items) ? (r.repair_job_items as Row[]) : []
  if (rawItems.length === 0) {
    return [
      {
        id: `${r.id}-item-1`,
        isDbItem: false,
        applianceType: r.appliance_type ?? '',
        machineType: r.appliance_type ?? '',
        brand: baseBm.brand,
        model: baseBm.model,
        serialNumber: str(r.serial_number),
        serialNo: str(r.serial_number),
        purchaseDate: str(r.purchase_date),
        warrantyStatus: toWarrantyStatus(r.warranty_status ?? r.warrantyStatus),
        symptom: r.symptom ?? '',
        details: cleanNote(r.details),
        diagnosis: cleanNote(r.diagnosis),
        resolution: cleanNote(r.resolution),
        result: cleanNote(r.result),
      },
    ]
  }

  const sorted = [...rawItems].sort((a, b) => {
    const diff = parseTimestamp(a.created_at) - parseTimestamp(b.created_at)
    if (diff !== 0) return diff
    return String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })

  return sorted.map((item) => ({
    id: String(item.id ?? crypto.randomUUID()),
    isDbItem: Boolean(item.id),
    applianceType: String(item.appliance_type ?? r.appliance_type ?? ''),
    machineType: String(item.appliance_type ?? r.appliance_type ?? ''),
    brand: String(item.brand ?? ''),
    model: String(item.model ?? ''),
    serialNumber: str(item.serial_number),
    serialNo: str(item.serial_number),
    purchaseDate: str(item.purchase_date),
    warrantyStatus: toWarrantyStatus(item.warranty_status ?? item.warrantyStatus),
    symptom: String(item.symptom ?? ''),
    details: cleanNote(item.details),
    diagnosis: cleanNote(item.diagnosis),
    resolution: cleanNote(item.resolution),
    result: cleanNote(item.result),
  }))
}

export function toRepairJobItemPatch(entry: {
  id: string
  warrantyStatus?: WarrantyStatus | null
  diagnosis?: string | null
  resolution?: string | null
  result?: string | null
}) {
  return {
    id: entry.id,
    warranty_status: entry.warrantyStatus ?? null,
    diagnosis: entry.diagnosis?.trim() || null,
    resolution: entry.resolution?.trim() || null,
    result: entry.result?.trim() || null,
  }
}

export function toJob(r: Row, parts: JobPart[]): RepairJob {
  const baseBm = splitBrandModel(r)
  const history = mergeJobHistory(r)
  const items = mapJobItems(r, baseBm)
  const appointmentAt = str(r.appointment_at ?? r.appointmentAt)
  const returnAppointmentAt = str(
    r.return_appointment_at ?? r.returnAppointmentAt,
  )
  const returnAppointmentNote = cleanNote(
    r.return_appointment_note ?? r.returnAppointmentNote,
  )
  const repairApprovedAt = str(r.repair_approved_at ?? r.repairApprovedAt)
  const completionRequestedAt = str(
    r.completion_requested_at ?? r.completionRequestedAt,
  )
  const returnReason = toReturnReason(r.return_reason ?? r.returnReason)

  return {
    id: r.id,
    jobNo: r.job_no,
    receivedAt: r.created_at,
    customerName: r.customer_name,
    phone: r.customer_phone,
    contactName: str(r.contact_name) || undefined,
    address: r.customer_address ?? '',
    machineType: r.appliance_type ?? '',
    ...baseBm,
    serialNo: str(r.serial_number) || undefined,
    symptom: r.symptom,
    details: cleanNote(r.details),
    items,
    receivedBy: r.created_by,
    technicianId: str(r.technician_id),
    appointmentAt,
    returnAppointmentAt,
    return_appointment_at: returnAppointmentAt,
    returnAppointmentNote,
    return_appointment_note: returnAppointmentNote,
    urgency: ((r.urgency as Urgency) ?? 'LOW') as Urgency,
    status: toStatus(r.status),
    note: cleanNote(r.note),
    diagnosis: cleanNote(r.diagnosis),
    resolution: cleanNote(r.resolution),
    result: cleanNote(r.result),
    repairApprovedAt,
    repair_approved_at: repairApprovedAt,
    completionRequestedAt,
    completion_requested_at: completionRequestedAt,
    returnReason,
    return_reason: returnReason,
    photos: Array.isArray(r.repair_job_photos) ? r.repair_job_photos.length : 0,
    history,
    parts,
  } as RepairJob
}

export interface ApplianceModelRow {
  id: string
  appliance_type: string
  brand: string
  model: string
  is_active?: boolean | null
  created_at?: string | null
}

export interface ApplianceModelDTO {
  id: string
  applianceType: string
  brand: string
  model: string
  isActive: boolean
  createdAt?: string
}

export function toApplianceModel(r: Row): ApplianceModelDTO {
  return {
    id: String(r.id ?? ''),
    applianceType: String(r.appliance_type ?? '').trim(),
    brand: String(r.brand ?? '').trim(),
    model: String(r.model ?? '').trim(),
    isActive: r.is_active == null ? true : Boolean(r.is_active),
    createdAt: str(r.created_at),
  }
}
