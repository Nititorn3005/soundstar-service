import type { LucideIcon } from 'lucide-react'

export type Role = 'ADMIN' | 'FRONT' | 'RECEPTION' | 'TECH'

export interface Profile {
  id: string
  username?: string
  fullName: string
  role: Role
  phone?: string
  active?: boolean
  canApprove?: boolean
  can_approve?: boolean
  isOwner?: boolean
  createdAt?: string
  mustChangePassword?: boolean
}

export const ROLE_LABEL: Record<Role | string, string> = {
  ADMIN: 'ผู้ดูแลระบบ',
  FRONT: 'หน้าร้าน',
  RECEPTION: 'เจ้าหน้าที่รับงาน',
  TECH: 'ช่างซ่อม',
}

export type JobStatus =
  | 'RECEIVED'
  | 'WAITING_ASSIGN'
  | 'ASSIGNED'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'WAITING_PARTS'
  | 'WAITING_APPROVAL'
  | 'PENDING_COMPLETION'
  | 'PENDING_RETURN'
  | 'COMPLETED'
  | 'CANCELLED'

export const STATUS_ORDER: JobStatus[] = [
  'RECEIVED',
  'WAITING_ASSIGN',
  'ASSIGNED',
  'SCHEDULED',
  'IN_PROGRESS',
  'WAITING_PARTS',
  'WAITING_APPROVAL',
  'PENDING_COMPLETION',
  'PENDING_RETURN',
  'COMPLETED',
  'CANCELLED',
]

export const OPEN_STATUSES: JobStatus[] = [
  'RECEIVED',
  'WAITING_ASSIGN',
  'ASSIGNED',
  'SCHEDULED',
  'IN_PROGRESS',
  'WAITING_PARTS',
  'WAITING_APPROVAL',
  'PENDING_COMPLETION',
  'PENDING_RETURN',
]

export const STATUS_LABEL: Record<JobStatus, string> = {
  RECEIVED: 'รับแจ้งงาน',
  WAITING_ASSIGN: 'รอมอบหมายช่าง',
  ASSIGNED: 'มอบหมายช่างแล้ว',
  SCHEDULED: 'นัดหมายแล้ว',
  IN_PROGRESS: 'กำลังดำเนินการซ่อม',
  WAITING_PARTS: 'รออะไหล่',
  WAITING_APPROVAL: 'รอลูกค้าอนุมัติซ่อม',
  PENDING_COMPLETION: 'รอตรวจรับปิดงาน',
  PENDING_RETURN: 'รอส่งเครื่องคืน',
  COMPLETED: 'ซ่อมสำเร็จ',
  CANCELLED: 'ยกเลิกงาน',
}

export const STATUS_TONE: Record<
  JobStatus,
  'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
> = {
  RECEIVED: 'info',
  WAITING_ASSIGN: 'warning',
  ASSIGNED: 'primary',
  SCHEDULED: 'info',
  IN_PROGRESS: 'primary',
  WAITING_PARTS: 'warning',
  WAITING_APPROVAL: 'warning',
  PENDING_COMPLETION: 'info',
  PENDING_RETURN: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
}

export type FieldVisitStatus =
  | 'UNSCHEDULED'
  | 'SCHEDULED'
  | 'OVERDUE'
  | 'PAST_WINDOW'

export const FIELD_VISIT_STATUS_LABEL: Record<FieldVisitStatus, string> = {
  UNSCHEDULED: 'รอลงนัด',
  SCHEDULED: 'นัดแล้ว',
  OVERDUE: 'เกินนัดเข้าหน้างาน',
  PAST_WINDOW: 'พ้นช่วงเข้าหน้างาน',
}

export const FIELD_VISIT_STATUS_TONE: Record<
  FieldVisitStatus,
  'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
> = {
  UNSCHEDULED: 'default',
  SCHEDULED: 'info',
  OVERDUE: 'danger',
  PAST_WINDOW: 'success',
}

export type ReturnReason = 'REPAIR_DONE' | 'NOT_APPROVED'

export const RETURN_REASON_LABEL: Record<ReturnReason, string> = {
  REPAIR_DONE: 'ซ่อมเสร็จรอคืน',
  NOT_APPROVED: 'ไม่อนุมัติซ่อมรอคืน',
}

export type UrgencyLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
export type Urgency = UrgencyLevel

export const URGENCY_LABEL: Record<UrgencyLevel | string, string> = {
  LOW: 'ปกติ',
  MEDIUM: 'ปานกลาง',
  HIGH: 'ด่วน',
  URGENT: 'ด่วนที่สุด',
}

export const MACHINE_TYPES = [
  'เครื่องซักฝาบน',
  'เครื่องซักฝาหน้า',
  'เครื่องอบผ้าเชิงพาณิชย์',
  'เครื่องซักผ้าเชิงพาณิชย์',
  'เครื่องอบผ้าอิเล็กทรอลัค',
  'เครื่องซักผ้า 2 ชั้น',
  'เครื่องแลกเหรียญ',
  'อื่นๆ',
]

export interface ApplianceModel {
  id: string
  applianceType: string
  brand: string
  model: string
  isActive?: boolean
  createdAt?: string
}

export type TransactionType = 'IN' | 'OUT' | 'ADJUST'
export type TxType = TransactionType

export const TX_LABEL: Record<TransactionType, string> = {
  IN: 'รับเข้าสต๊อก',
  OUT: 'เบิกใช้งาน',
  ADJUST: 'ปรับปรุงสต๊อก',
}

export interface JobPartUsage {
  partId: string
  qty: number
  at?: string
  by?: string
}
export type JobPart = JobPartUsage

export interface JobQuoteItem {
  description?: string
  qty: number
  unit?: string
  unitPrice: number
}

export interface JobItem {
  id?: string
  applianceType?: string
  machineType?: string
  brand: string
  model?: string | null
  serialNumber?: string | null
  serialNo?: string | null
  purchaseDate?: string | null
  symptom: string
  details?: string | null
  diagnosis?: string | null
  resolution?: string | null
  result?: string | null
}

export interface JobHistoryEntry {
  id: string
  from: JobStatus | string | null
  to: JobStatus | string
  at: string
  by?: string
  note?: string | null
}
export type JobHistory = JobHistoryEntry

export interface Job {
  id: string
  jobNo: string
  customerName: string
  phone: string
  contactName?: string | null
  address?: string
  brand: string
  model: string
  serialNo?: string | null
  symptom: string
  details?: string | null
  items?: JobItem[]
  technicianId?: string
  status: JobStatus
  receivedAt: string
  receivedBy?: string
  updatedAt?: string
  dueDate?: string
  appointmentAt?: string | null
  returnAppointmentAt?: string | null
  return_appointment_at?: string | null
  returnAppointmentNote?: string | null
  return_appointment_note?: string | null
  notes?: string
  urgency?: UrgencyLevel
  machineType?: string
  parts?: JobPartUsage[]
  history?: JobHistoryEntry[]
  diagnosis?: string
  resolution?: string
  result?: string
  repairApprovedAt?: string | null
  repair_approved_at?: string | null
  repairApprovedBy?: string
  completionRequestedAt?: string | null
  completion_requested_at?: string | null
  returnReason?: ReturnReason | null
  return_reason?: ReturnReason | null
  quotedTotal?: number | null
  quoteItems?: JobQuoteItem[]
}

export interface RepairJob extends Job {
  parts: JobPartUsage[]
}

export interface InventoryItem {
  id: string
  code: string
  name: string
  category?: string
  compatible?: string
  qty: number
  minQty: number
  minStock?: number
  reorderPoint?: number
  unit: string
  price: number
  location?: string
  note?: string | null
  onHand?: number
  sellPrice?: number
  cost?: number
}

export interface InventoryTransaction {
  id: string
  partId: string
  type: TransactionType
  qty: number
  balanceAfter: number
  at: string
  by: string
  jobId?: string | null
  reference?: string | null
  reason?: string | null
}

export type InventoryTx = InventoryTransaction

export interface Company {
  id?: string
  nameTh: string
  nameEn: string
  address: string
  phone?: string
  phones: string
  taxId?: string | null
  logoUrl?: string | null
  logo_url?: string | null
  logo?: string | null
}

export interface StatusMeta {
  label: string
  icon?: LucideIcon
}

export function fmtBaht(value: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0)
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const REPAIR_DONE_RESULT_RE =
  /สำเร็จ|เสร็จ|เรียบร้อย|ซ่อมแล้ว|เปลี่ยนอะไหล่แล้ว|ทดสอบผ่าน|ปรับจูน|ใช้งานได้ปกติ/i
const NOT_APPROVED_RESULT_RE =
  /ไม่อนุมัติ|ไม่ซ่อม|ปฏิเสธ|ไม่ประสงค์ซ่อม|ยกเลิกซ่อม|ซ่อมไม่ได้|ไม่คุ้มค่าซ่อม/i
const NOT_APPROVED_NOTES_RE = /ไม่อนุมัติ|ไม่ซ่อม|ปฏิเสธ/i

export function canEnterPendingReturn(
  job: Pick<
    Job,
    | 'resolution'
    | 'result'
    | 'repairApprovedAt'
    | 'repair_approved_at'
    | 'returnReason'
    | 'return_reason'
    | 'notes'
  >,
): boolean {
  const repairDone = Boolean(
    (job.resolution && job.resolution.trim()) ||
      (job.result && REPAIR_DONE_RESULT_RE.test(job.result)) ||
      job.returnReason === 'REPAIR_DONE' ||
      job.return_reason === 'REPAIR_DONE',
  )
  const customerRejected = Boolean(
    job.returnReason === 'NOT_APPROVED' ||
      job.return_reason === 'NOT_APPROVED' ||
      (job.result && NOT_APPROVED_RESULT_RE.test(job.result)) ||
      (job.notes && NOT_APPROVED_NOTES_RE.test(job.notes)),
  )
  return repairDone || customerRejected
}

export function canRevertFromPendingReturn(role?: Role | string | null): boolean {
  return role === 'ADMIN'
}

export function allowedNextStatuses(currentStatus: JobStatus): JobStatus[] {
  switch (currentStatus) {
    case 'RECEIVED':
      return ['WAITING_ASSIGN', 'ASSIGNED', 'SCHEDULED', 'CANCELLED']
    case 'WAITING_ASSIGN':
      return ['ASSIGNED', 'SCHEDULED', 'CANCELLED']
    case 'ASSIGNED':
      return ['SCHEDULED', 'IN_PROGRESS', 'WAITING_PARTS', 'CANCELLED']
    case 'SCHEDULED':
      return [
        'IN_PROGRESS',
        'WAITING_PARTS',
        'WAITING_APPROVAL',
        'PENDING_RETURN',
        'CANCELLED',
      ]
    case 'IN_PROGRESS':
      return [
        'WAITING_PARTS',
        'WAITING_APPROVAL',
        'PENDING_COMPLETION',
        'PENDING_RETURN',
        'COMPLETED',
        'CANCELLED',
      ]
    case 'WAITING_PARTS':
      return [
        'IN_PROGRESS',
        'WAITING_APPROVAL',
        'PENDING_RETURN',
        'CANCELLED',
      ]
    case 'WAITING_APPROVAL':
      return [
        'IN_PROGRESS',
        'WAITING_PARTS',
        'PENDING_RETURN',
        'COMPLETED',
        'CANCELLED',
      ]
    case 'PENDING_COMPLETION':
      return ['IN_PROGRESS', 'COMPLETED', 'CANCELLED']
    case 'PENDING_RETURN':
      return ['COMPLETED', 'CANCELLED']
    case 'COMPLETED':
    case 'CANCELLED':
      return []
    default:
      return STATUS_ORDER
  }
}

const PAST_FIELD_VISIT_STATUSES = new Set<JobStatus>([
  'PENDING_RETURN',
  'COMPLETED',
  'CANCELLED',
])

export function getFieldVisitStatus(
  appointmentAt: string | null | undefined,
  status?: JobStatus | string | null,
  now = new Date(),
): FieldVisitStatus {
  if (status && PAST_FIELD_VISIT_STATUSES.has(status as JobStatus)) {
    return 'PAST_WINDOW'
  }
  if (!appointmentAt) return 'UNSCHEDULED'
  const apptTime = Date.parse(appointmentAt)
  if (!Number.isNaN(apptTime) && apptTime < now.getTime()) {
    return 'OVERDUE'
  }
  return 'SCHEDULED'
}

export function isOverdue(dueDate?: string, status?: JobStatus): boolean {
  if (!dueDate || !status) return false
  if (PAST_FIELD_VISIT_STATUSES.has(status)) return false
  const due = new Date(dueDate).getTime()
  if (Number.isNaN(due)) return false
  return due < Date.now()
}

/**
 * ฟังก์ชันเจเนอเรตเลขที่ใบงานซ่อม (Job No.)
 * โครงสร้าง: SS-YYMM-XXX (เช่น SS-6911-001)
 */
export function generateJobNo(existingJobs: Job[]): string {
  const now = new Date()
  const thYear = now.getFullYear() + 543
  const yy = String(thYear).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')

  const prefix = `SS-${yy}${mm}-`
  let maxSeq = 0
  for (const j of existingJobs) {
    if (!j.jobNo || !j.jobNo.startsWith(prefix)) continue
    const suffix = j.jobNo.slice(prefix.length)
    if (!/^\d+$/.test(suffix)) continue
    const seq = Number.parseInt(suffix, 10)
    if (Number.isFinite(seq) && seq > maxSeq) {
      maxSeq = seq
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(3, '0')

  return `${prefix}${nextSeq}`
}
