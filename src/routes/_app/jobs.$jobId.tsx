import * as React from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FilePlus2,
  FileSearch,
  FileText,
  MoreHorizontal,
  PackageMinus,
  Pencil,
  PhoneCall,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, Field, JobNo, Panel, StatusBadge } from '@/components/app/shell'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  FIELD_VISIT_STATUS_LABEL,
  FIELD_VISIT_STATUS_TONE,
  MACHINE_TYPES,
  RETURN_REASON_LABEL,
  STATUS_LABEL,
  URGENCY_LABEL,
  allowedNextStatuses,
  canEnterPendingReturn,
  canRevertFromPendingReturn,
  fmtDateTime,
  getFieldVisitStatus,
  isOverdue,
  type FieldVisitStatus,
  type JobStatus as DomainJobStatus,
  type RepairJob,
  type ReturnReason,
  type UrgencyLevel,
} from '@/lib/domain'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { analyzeSymptoms } from '@/utils/symptomAnalyzer'

type JobStatus = DomainJobStatus | 'PENDING_RETURN'
type Urgency = UrgencyLevel

const REPAIR_RESULT_OPTIONS = [
  'ซ่อมสำเร็จ / ใช้งานได้ปกติ',
  'เปลี่ยนอะไหล่แล้ว / ทดสอบผ่าน',
  'ปรับจูนและทำความสะอาด / ใช้งานได้ปกติ',
  'รออะไหล่ / นัดเข้าซ่อมซ้ำ',
  'ส่งซ่อมศูนย์ / ส่งซ่อมต่อ',
  'ลูกค้าไม่ประสงค์ซ่อม / ยกเลิกซ่อม',
  'ซ่อมไม่ได้ / ไม่คุ้มค่าซ่อม',
  'อื่นๆ',
]

const CALL_LOG_TEMPLATES = [
  'โทรติดต่อลูกค้าแล้ว — ไม่รับสาย',
  'โทรแจ้งประเมินราคาซ่อมแล้ว — ลูกค้าอนุมัติซ่อม',
  'โทรแจ้งประเมินราคาซ่อมแล้ว — ลูกค้ารอตัดสินใจ',
  'โทรนัดหมายเข้าซ่อมหน้างานแล้ว',
  'ลูกค้าขอเลื่อนนัดเข้าซ่อม',
  'โทรแจ้งซ่อมเสร็จเรียบร้อย / นัดส่งมอบคืน',
]

const WARRANTY_DAYS = 30
const REVERT_FALLBACK_CANDIDATES: JobStatus[] = [
  'IN_PROGRESS',
  'WAITING_PARTS',
  'WAITING_APPROVAL',
]

interface NormalizedJobItem {
  id: string
  machineType: string
  brand: string
  model: string
  serialNo?: string
  purchaseDate?: string
  symptom: string
  details?: string
  diagnosis?: string
  resolution?: string
  result?: string
}

interface QuoteLineItem {
  id: string
  source?: 'JOB_PART' | 'SERVICE' | 'CUSTOM'
  description: string
  qty: number
  unit: string
  unitPrice: number
}

interface WarrantyMatch {
  job: RepairJob
  completedAt: string
  daysAgo: number
  remainingDays: number
  sameMachine: boolean
}

export const Route = createFileRoute('/_app/jobs/$jobId')({
  head: () => ({ meta: [{ title: 'รายละเอียดงานซ่อม · Hatyai Soundstar' }] }),
  component: JobDetail,
})

function getCompanyLogoSrc(company: unknown): string | undefined {
  const c = company as
    | {
        logoUrl?: string | null
        logo_url?: string | null
        logo?: string | null
      }
    | undefined
  const raw = c?.logoUrl ?? c?.logo_url ?? c?.logo
  if (!raw || !String(raw).trim()) return '/logo.png'
  return String(raw).trim()
}

function isPendingReturn(status: unknown): boolean {
  const s = String(status ?? '').trim().toUpperCase()
  return s === 'PENDING_RETURN' || s === 'WAITING_RETURN' || s === 'RETURN_PENDING'
}

function getStatusLabel(status: unknown): string {
  if (isPendingReturn(status)) return 'รอส่งเครื่องคืน'
  return STATUS_LABEL[status as DomainJobStatus] || String(status)
}

function getReturnAppointmentAt(job: RepairJob): string | undefined {
  const j = job as RepairJob & {
    returnAppointmentAt?: string | null
    return_appointment_at?: string | null
  }
  const raw = j.returnAppointmentAt ?? j.return_appointment_at
  return raw ? String(raw) : undefined
}

function getReturnAppointmentNote(job: RepairJob): string | undefined {
  const j = job as RepairJob & {
    returnAppointmentNote?: string | null
    return_appointment_note?: string | null
  }
  const raw = j.returnAppointmentNote ?? j.return_appointment_note
  return raw ? String(raw) : undefined
}

function fieldVisitBadgeClass(status: FieldVisitStatus): string {
  switch (FIELD_VISIT_STATUS_TONE[status]) {
    case 'danger':
      return 'border-rose-300 bg-rose-100 text-rose-900'
    case 'info':
      return 'border-sky-300 bg-sky-100 text-sky-900'
    case 'success':
      return 'border-emerald-300 bg-emerald-100 text-emerald-900'
    default:
      return 'border-slate-300 bg-slate-100 text-slate-700'
  }
}

function hasPendingCompletionRequest(job: RepairJob): boolean {
  const j = job as RepairJob & {
    status?: string
    completionRequestedAt?: string | null
    completion_requested_at?: string | null
  }
  if (j.status === 'PENDING_COMPLETION') return true
  if (job.status === 'COMPLETED' || job.status === 'CANCELLED') return false
  return Boolean(j.completionRequestedAt || j.completion_requested_at)
}

function detectReturnReason(job: RepairJob): ReturnReason {
  const direct = String(
    (job as RepairJob & { returnReason?: unknown; return_reason?: unknown }).returnReason ??
      (job as RepairJob & { return_reason?: unknown }).return_reason ??
      '',
  )
    .trim()
    .toUpperCase()
  if (direct === 'NOT_APPROVED' || direct === 'REJECTED') return 'NOT_APPROVED'
  if (direct === 'REPAIR_DONE' || direct === 'COMPLETED') return 'REPAIR_DONE'

  const latestHistoryText = Array.isArray(job.history)
    ? [...job.history]
        .reverse()
        .slice(0, 3)
        .map((h) => `${h.note ?? ''} ${(h as { reason?: string }).reason ?? ''}`)
        .join(' ')
    : ''
  const combined = `${latestHistoryText} ${job.result ?? ''} ${job.notes ?? ''}`
  if (/ไม่อนุมัติ|ไม่ซ่อม|ปฏิเสธ|ไม่ประสงค์ซ่อม|ยกเลิกซ่อม|ซ่อมไม่ได้|ไม่คุ้มค่าซ่อม/i.test(combined)) return 'NOT_APPROVED'
  return 'REPAIR_DONE'
}

function cleanModel(model?: string): string {
  if (!model) return ''
  const trimmed = model.trim()
  return trimmed === '-' ? '' : trimmed
}

function formatBrandModel(job: { brand?: string; model?: string }): string {
  const brand = job.brand?.trim() || ''
  const model = cleanModel(job.model)
  return [brand, model].filter(Boolean).join(' ') || '—'
}

function normalizePhoneDigits(phone?: string): string {
  return (phone || '').replace(/\D/g, '')
}

function getJobItems(job: RepairJob): NormalizedJobItem[] {
  const rawItems = (job as RepairJob & { items?: Array<Record<string, unknown>> }).items
  if (Array.isArray(rawItems) && rawItems.length > 0) {
    return rawItems.map((item, idx) => ({
      id: String(item.id ?? `${job.id}-item-${idx}`),
      machineType: String(item.machineType ?? item.applianceType ?? job.machineType ?? '—'),
      brand: String(item.brand ?? ''),
      model: String(item.model ?? ''),
      serialNo: item.serialNo ? String(item.serialNo) : item.serialNumber ? String(item.serialNumber) : undefined,
      purchaseDate: item.purchaseDate ? String(item.purchaseDate) : undefined,
      symptom: String(item.symptom ?? ''),
      details: item.details ? String(item.details) : undefined,
      diagnosis: item.diagnosis ? String(item.diagnosis) : idx === 0 ? job.diagnosis : undefined,
      resolution: item.resolution ? String(item.resolution) : idx === 0 ? job.resolution : undefined,
      result: item.result ? String(item.result) : idx === 0 ? job.result : undefined,
    }))
  }
  return [
    {
      id: `${job.id}-item-0`,
      machineType: (job as RepairJob & { applianceType?: string }).applianceType || job.machineType || '—',
      brand: job.brand || '',
      model: job.model || '',
      serialNo: (job as RepairJob & { serialNo?: string }).serialNo,
      symptom: job.symptom || '—',
      details: (job as RepairJob & { details?: string }).details,
      diagnosis: job.diagnosis,
      resolution: job.resolution,
      result: job.result,
    },
  ]
}

function getRepairApprovedAt(job: RepairJob): string | null {
  const raw = job as RepairJob & { repairApprovedAt?: string | null; repair_approved_at?: string | null }
  if (raw.repairApprovedAt) return raw.repairApprovedAt
  if (raw.repair_approved_at) return raw.repair_approved_at
  if (job.status === 'WAITING_APPROVAL' || job.status === 'CANCELLED') return null
  if (Array.isArray(job.history)) {
    const approvedEntry = [...job.history]
      .reverse()
      .find(
        (h) =>
          h.from === 'WAITING_APPROVAL' &&
          (h.to === 'IN_PROGRESS' || h.to === 'WAITING_PARTS' || h.to === 'COMPLETED' || isPendingReturn(h.to)),
      )
    if (approvedEntry?.at) return approvedEntry.at
  }
  return null
}

function getCompletedTimestamp(job: RepairJob): string | null {
  if (job.status !== 'COMPLETED') return null
  if (Array.isArray(job.history)) {
    const endEntry = [...job.history].reverse().find((h) => h.to === 'COMPLETED')
    if (endEntry?.at) return endEntry.at
  }
  const updatedAt = (job as RepairJob & { updatedAt?: string }).updatedAt
  return updatedAt || job.receivedAt
}

function findWarrantyMatches(currentJob: RepairJob, allJobs: RepairJob[]): WarrantyMatch[] {
  const curPhone = normalizePhoneDigits(currentJob.phone)
  const curName = currentJob.customerName.trim().toLowerCase()
  const curItems = getJobItems(currentJob)
  const curSerials = new Set(
    curItems.map((i) => (i.serialNo || '').trim().toLowerCase()).filter((s) => s && s !== '-'),
  )
  const curBrands = new Set(curItems.map((i) => i.brand.trim().toLowerCase()).filter(Boolean))
  const refMs = new Date(currentJob.receivedAt).getTime() || Date.now()

  const matches: WarrantyMatch[] = []

  for (const other of allJobs) {
    if (other.id === currentJob.id || other.status !== 'COMPLETED') continue
    const completedAt = getCompletedTimestamp(other)
    if (!completedAt) continue
    const compMs = new Date(completedAt).getTime()
    if (Number.isNaN(compMs) || compMs > refMs) continue

    const daysAgo = Math.floor((refMs - compMs) / (1000 * 60 * 60 * 24))
    if (daysAgo > WARRANTY_DAYS) continue

    const otherPhone = normalizePhoneDigits(other.phone)
    const otherName = other.customerName.trim().toLowerCase()
    const otherItems = getJobItems(other)
    const otherSerials = otherItems
      .map((i) => (i.serialNo || '').trim().toLowerCase())
      .filter((s) => s && s !== '-')

    const serialMatched = otherSerials.some((s) => curSerials.has(s))
    const phoneMatched = Boolean(curPhone && otherPhone && curPhone === otherPhone)
    const nameMatched = Boolean(curName && otherName && curName === otherName)

    if (!serialMatched && !phoneMatched && !nameMatched) continue

    const brandMatched = otherItems.some((i) => curBrands.has(i.brand.trim().toLowerCase()))
    matches.push({
      job: other,
      completedAt,
      daysAgo,
      remainingDays: Math.max(0, WARRANTY_DAYS - daysAgo),
      sameMachine: serialMatched || brandMatched,
    })
  }

  return matches.sort((a, b) => a.daysAgo - b.daysAgo)
}

function getElapsedRepairInfo(job: RepairJob): {
  days: number
  label: string
  tone: 'normal' | 'warn' | 'danger' | 'done' | 'return'
} {
  if (isPendingReturn(job.status)) {
    let sinceMs = Number.NaN
    if (Array.isArray(job.history)) {
      const entry = [...job.history].reverse().find((h) => isPendingReturn(h.to))
      if (entry?.at) sinceMs = new Date(entry.at).getTime()
    }
    if (Number.isNaN(sinceMs)) {
      const updated = (job as RepairJob & { updatedAt?: string }).updatedAt
      sinceMs = new Date(updated || job.receivedAt).getTime()
    }
    const waitDays = Number.isNaN(sinceMs)
      ? 0
      : Math.max(0, Math.floor((Date.now() - sinceMs) / (1000 * 60 * 60 * 24)))
    return {
      days: waitDays,
      label: waitDays === 0 ? 'รอส่งคืนวันนี้' : `รอส่งคืน ${waitDays} วัน`,
      tone: waitDays >= 5 ? 'danger' : waitDays >= 3 ? 'warn' : 'return',
    }
  }

  const startMs = new Date(job.receivedAt).getTime()
  if (Number.isNaN(startMs)) return { days: 0, label: 'แจ้งวันนี้', tone: 'normal' }

  const closed = job.status === 'COMPLETED' || job.status === 'CANCELLED'
  let endMs = Date.now()
  if (closed) {
    if (Array.isArray(job.history)) {
      const endEntry = [...job.history].reverse().find((h) => h.to === job.status)
      if (endEntry?.at) endMs = new Date(endEntry.at).getTime()
    } else if ((job as RepairJob & { updatedAt?: string }).updatedAt) {
      endMs = new Date((job as RepairJob & { updatedAt?: string }).updatedAt!).getTime()
    }
  }

  const diffDays = Math.max(0, Math.floor((endMs - startMs) / (1000 * 60 * 60 * 24)))
  if (job.status === 'COMPLETED') {
    return {
      days: diffDays,
      label: diffDays === 0 ? 'ซ่อมเสร็จภายในวันที่แจ้ง' : `ใช้เวลาซ่อม ${diffDays} วัน`,
      tone: 'done',
    }
  }
  if (job.status === 'CANCELLED') {
    return {
      days: diffDays,
      label: diffDays === 0 ? 'ยกเลิกภายในวันที่แจ้ง' : `ยกเลิกหลังแจ้ง ${diffDays} วัน`,
      tone: 'normal',
    }
  }
  return {
    days: diffDays,
    label: diffDays === 0 ? 'แจ้งวันนี้' : `ผ่านมาแล้ว ${diffDays} วัน`,
    tone: diffDays >= 7 ? 'danger' : diffDays >= 3 ? 'warn' : 'normal',
  }
}

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fmtMoney(n: number): string {
  return n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function applyPrintLayout(el: HTMLElement, compact: number, fs: number) {
  const c = Math.max(0, Math.min(1, compact))
  const lerp = (start: number, end: number) => +(start + (end - start) * c).toFixed(2)
  const fsRatio = Math.max(0, Math.min(1, (11.5 - fs) / (11.5 - 9.25)))
  const logoH = +(lerp(52, 36) - fsRatio * 6).toFixed(2)

  el.style.setProperty('--p-fs', `${fs.toFixed(2)}px`)
  el.style.setProperty('--p-gap', `${lerp(7, 3)}px`)
  el.style.setProperty('--p-pad', `${lerp(8, 3.5)}px`)
  el.style.setProperty('--p-cell-y', `${lerp(5.5, 2)}px`)
  el.style.setProperty('--p-line-pt', `${lerp(14, 8)}px`)
  el.style.setProperty('--p-sig-gap', `${lerp(24, 14)}px`)
  el.style.setProperty('--p-logo-h', `${Math.max(28, logoH)}px`)
  el.style.setProperty('--p-lh', `${lerp(1.28, 1.16)}`)
}

function isChromiumDesktopPrint(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isMobile = /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS/i.test(ua)
  const isChromium = /Chrome|Chromium|Edg/i.test(ua) && !/OPR|Opera/i.test(ua)
  return isChromium && !isMobile
}

function fitSheetToOnePageSync(el: HTMLElement | null) {
  if (!el) return

  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;left:-10000px;top:0;width:190mm;height:274mm;visibility:hidden;pointer-events:none;'
  document.body.appendChild(probe)
  const maxHeight = probe.getBoundingClientRect().height || 1035
  probe.remove()

  const styleWithZoom = el.style as CSSStyleDeclaration & { zoom?: string }
  styleWithZoom.zoom = ''
  el.style.transform = ''
  el.style.transformOrigin = ''
  el.classList.add('print-measuring')

  try {
    const measureHeight = () => Math.max(el.scrollHeight, Math.ceil(el.getBoundingClientRect().height))

    let compact = 0
    let fs = 11.5
    applyPrintLayout(el, compact, fs)

    while (measureHeight() > maxHeight && compact < 1) {
      compact = Math.min(1, +(compact + 0.05).toFixed(2))
      applyPrintLayout(el, compact, fs)
    }

    while (measureHeight() > maxHeight && fs > 9.25) {
      fs = Math.max(9.25, +(fs - 0.25).toFixed(2))
      applyPrintLayout(el, 1, fs)
    }

    const finalHeight = measureHeight()
    if (finalHeight > maxHeight && isChromiumDesktopPrint()) {
      const ratio = Math.max(0.72, Math.min(1, maxHeight / finalHeight))
      styleWithZoom.zoom = ratio.toFixed(3)
    }
  } finally {
    el.classList.remove('print-measuring')
  }
}

function JobDetail() {
  const { jobId } = Route.useParams()
  const { jobs, currentUser } = useAppStore()
  const job = jobs.find((j) => j.id === jobId)
  const canSee = job && (currentUser?.role !== 'TECH' || job.technicianId === currentUser.id)
  if (!job || !canSee) {
    return (
      <EmptyState
        icon={FileSearch}
        title="ไม่พบใบงาน"
        description="ใบงานนี้อาจไม่มีอยู่ หรือคุณไม่มีสิทธิ์เข้าถึง"
        action={
          <Button asChild variant="outline">
            <Link to="/jobs">กลับรายการงานซ่อม</Link>
          </Button>
        }
      />
    )
  }
  return <JobView job={job} />
}

function JobView({ job }: { job: RepairJob }) {
  const { currentUser, profileName, inventory, company, moveStock, changeStatus, updateJob, jobs } = useAppStore()
  const role = currentUser!.role
  const isAdmin = role === 'ADMIN'
  const [cancelDialogOpen, setCancelDialogOpen] = React.useState(false)
  const [completeDialogOpen, setCompleteDialogOpen] = React.useState(false)
  const [pendingReturnDialogOpen, setPendingReturnDialogOpen] = React.useState(false)
  const [revertDialogOpen, setRevertDialogOpen] = React.useState(false)
  const [isClosing, setIsClosing] = React.useState(false)
  const [changingStatusTo, setChangingStatusTo] = React.useState<JobStatus | null>(null)
  const [revertingStatus, setRevertingStatus] = React.useState(false)
  const [changingUrgency, setChangingUrgency] = React.useState(false)
  const [partOpen, setPartOpen] = React.useState(false)
  const [editCustomerOpen, setEditCustomerOpen] = React.useState(false)
  const [editItemsOpen, setEditItemsOpen] = React.useState(false)
  const [callLogOpen, setCallLogOpen] = React.useState(false)
  const [quoteOpen, setQuoteOpen] = React.useState(false)
  const [copiedLine, setCopiedLine] = React.useState(false)
  const [returningPartIdx, setReturningPartIdx] = React.useState<number | null>(null)

  const [openMenu, setOpenMenu] = React.useState<'STATUS' | 'ACTION' | 'PRINT' | 'URGENCY' | null>(null)
  const menuContainerRef = React.useRef<HTMLDivElement>(null)
  const repairNotesRef = React.useRef<HTMLDivElement>(null)
  const printSheetRef = React.useRef<HTMLDivElement | null>(null)
  const [printRequest, setPrintRequest] = React.useState<{ mode: 'FIELD' | 'QUOTE'; seq: number } | null>(null)
  const activePrintMode = printRequest?.mode ?? 'FIELD'
  const companyLogoSrc = React.useMemo(() => getCompanyLogoSrc(company), [company])

  React.useEffect(() => {
    if (!openMenu) return
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [openMenu])

  React.useEffect(() => {
    const onBeforePrint = () => fitSheetToOnePageSync(printSheetRef.current)
    const onAfterPrint = () => {
      const el = printSheetRef.current
      if (!el) return
      const styleWithZoom = el.style as CSSStyleDeclaration & { zoom?: string }
      styleWithZoom.zoom = ''
    }
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
    }
  }, [])

  React.useEffect(() => {
    if (!printRequest) return
    let cancelled = false
    const run = async () => {
      await new Promise((r) => window.setTimeout(r, printRequest.mode === 'QUOTE' ? 220 : 80))
      if (cancelled) return

      if (document.fonts?.ready) {
        await Promise.race([document.fonts.ready, new Promise((r) => window.setTimeout(r, 800))])
      }
      if (cancelled) return

      const el = printSheetRef.current
      if (el) {
        const imgs = Array.from(el.querySelectorAll('img'))
        await Promise.race([
          Promise.all(
            imgs.map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise<void>((resolve) => {
                    img.addEventListener('load', () => resolve(), { once: true })
                    img.addEventListener('error', () => resolve(), { once: true })
                  }),
            ),
          ),
          new Promise((r) => window.setTimeout(r, 600)),
        ])
        if (cancelled) return
        fitSheetToOnePageSync(el)
      }

      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
      if (cancelled) return

      window.print()
      setPrintRequest(null)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [printRequest])

  const [quoteLines, setQuoteLines] = React.useState<QuoteLineItem[]>([])
  const [quoteStockPartId, setQuoteStockPartId] = React.useState('')
  const [quoteVat, setQuoteVat] = React.useState(false)
  const [quoteValidDays, setQuoteValidDays] = React.useState(15)
  const [quoteNote, setQuoteNote] = React.useState(
    '• กรุณาอนุมัติใบเสนอราคา ก่อนดำเนินการเบิกอะไหล่และเข้าซ่อม\n• อะไหล่แท้รับประกัน 1 เดือน นับจากวันที่ส่งมอบงานซ่อม',
  )

  const baseNext = allowedNextStatuses(job.status as DomainJobStatus)
  const next: JobStatus[] = React.useMemo(() => {
    const list = new Set<JobStatus>(baseNext)
    if (
      job.status === 'IN_PROGRESS' ||
      job.status === 'WAITING_PARTS' ||
      job.status === 'WAITING_APPROVAL' ||
      job.status === 'SCHEDULED'
    ) {
      list.add('PENDING_RETURN')
    }
    if (isPendingReturn(job.status)) {
      list.add('COMPLETED')
      list.add('CANCELLED')
    }
    return Array.from(list)
  }, [baseNext, job.status])

  const isFrontDesk = role === 'FRONT' || role === 'RECEPTION'
  const canWork = role === 'ADMIN' || (role === 'TECH' && job.technicianId === currentUser!.id)
  const canEditCustomer = role === 'ADMIN' || isFrontDesk
  const closed = job.status === 'COMPLETED' || job.status === 'CANCELLED'
  const inPendingReturn = isPendingReturn(job.status)
  const pendingCompletionApproval = hasPendingCompletionRequest(job)
  const latestRevisionNote = React.useMemo(() => {
    if (closed || pendingCompletionApproval || !Array.isArray(job.history)) return null
    const last = [...job.history].reverse().find((h) => h.note?.includes('ส่งกลับแก้ไข'))
    return last?.note || null
  }, [closed, pendingCompletionApproval, job.history])
  const returnReason = React.useMemo(() => (inPendingReturn ? detectReturnReason(job) : null), [inPendingReturn, job])
  const jobItems = React.useMemo(() => getJobItems(job), [job])
  const symptomAnalyses = React.useMemo(
    () => analyzeSymptoms(jobItems.flatMap((it) => [it.symptom, it.details])),
    [jobItems],
  )
  const elapsedInfo = getElapsedRepairInfo(job)
  const warrantyMatches = React.useMemo(() => findWarrantyMatches(job, jobs), [job, jobs])
  const repairApprovedAt = React.useMemo(() => getRepairApprovedAt(job), [job])
  const apptAt = (job as RepairJob & { appointmentAt?: string | null }).appointmentAt ?? undefined
  const returnApptAt = getReturnAppointmentAt(job)
  const returnApptNote = getReturnAppointmentNote(job)
  const fieldVisitStatus = getFieldVisitStatus(apptAt, job.status)
  const isUnscheduledAssign =
    (job.status === 'WAITING_ASSIGN' || job.status === 'ASSIGNED') &&
    fieldVisitStatus === 'UNSCHEDULED'

  const previousStatus = React.useMemo<JobStatus | null>(() => {
    if (!Array.isArray(job.history) || job.history.length === 0) return null
    for (let i = job.history.length - 1; i >= 0; i--) {
      const entry = job.history[i]
      if (!entry || entry.note?.startsWith('📞')) continue
      if (entry.from && entry.to === job.status && entry.from !== job.status) {
        return entry.from as JobStatus
      }
    }
    for (let i = job.history.length - 1; i >= 0; i--) {
      const entry = job.history[i]
      if (!entry || entry.note?.startsWith('📞')) continue
      if (entry.from && entry.from !== job.status) {
        return entry.from as JobStatus
      }
    }
    return null
  }, [job.history, job.status])

  const canRevertFromCompleted = isAdmin && job.status === 'COMPLETED'
  const canRevertStatus =
    Boolean(previousStatus) &&
    job.status !== 'CANCELLED' &&
    (inPendingReturn
      ? canRevertFromPendingReturn(role)
      : canRevertFromCompleted || (!closed && (canWork || isFrontDesk)))

  const primaryNextStatus = React.useMemo<JobStatus | null>(() => {
    if (next.length === 0) return null
    if (inPendingReturn) return 'COMPLETED'

    const priorityByStatus: Partial<Record<JobStatus, JobStatus[]>> = {
      WAITING_APPROVAL: ['IN_PROGRESS', 'WAITING_PARTS', 'PENDING_RETURN', 'COMPLETED'],
      IN_PROGRESS: ['WAITING_PARTS', 'PENDING_RETURN', 'COMPLETED', 'WAITING_APPROVAL'],
      WAITING_PARTS: ['IN_PROGRESS', 'PENDING_RETURN', 'COMPLETED'],
      SCHEDULED: ['IN_PROGRESS', 'WAITING_PARTS', 'PENDING_RETURN', 'COMPLETED'],
      ASSIGNED: ['SCHEDULED', 'IN_PROGRESS', 'PENDING_RETURN'],
      WAITING_ASSIGN: ['ASSIGNED', 'SCHEDULED', 'IN_PROGRESS'],
    }

    const order = priorityByStatus[job.status as JobStatus]
    if (order) {
      for (const candidate of order) {
        if (next.includes(candidate)) return candidate
      }
    }

    const nonCancel = next.filter((s) => s !== 'CANCELLED' && s !== 'SCHEDULED')
    return nonCancel[0] ?? next.find((s) => s !== 'CANCELLED') ?? next[0]
  }, [next, job.status, inPendingReturn])

  const secondaryNextStatuses = React.useMemo<JobStatus[]>(() => {
    if (!primaryNextStatus) return []
    return next.filter((s) => s !== primaryNextStatus)
  }, [next, primaryNextStatus])

  const normalSecondaryStatuses = React.useMemo(() => {
    const filtered = secondaryNextStatuses.filter((s) => {
      if (s === 'CANCELLED') return false
      if (job.status === 'IN_PROGRESS' && s === 'SCHEDULED') return false
      return true
    })
    const rank: Partial<Record<JobStatus, number>> = {
      WAITING_PARTS: 1,
      WAITING_APPROVAL: 2,
      PENDING_RETURN: 3,
      COMPLETED: 4,
      IN_PROGRESS: 5,
      SCHEDULED: 6,
    }
    return [...filtered].sort((a, b) => (rank[a] ?? 99) - (rank[b] ?? 99))
  }, [secondaryNextStatuses, job.status])
  const riskySecondaryStatuses = React.useMemo(
    () => secondaryNextStatuses.filter((s) => s === 'CANCELLED'),
    [secondaryNextStatuses],
  )

  const primaryButtonLabel = React.useMemo(() => {
    if (!primaryNextStatus) return ''
    if (job.status === 'WAITING_APPROVAL' && primaryNextStatus === 'IN_PROGRESS') {
      return 'ลูกค้าอนุมัติ → เริ่มซ่อม'
    }
    if (primaryNextStatus === 'COMPLETED' && role === 'TECH' && !inPendingReturn) {
      return pendingCompletionApproval ? 'รอตรวจรับปิดงาน' : 'ส่งขออนุมัติปิดงาน'
    }
    return getStatusLabel(primaryNextStatus)
  }, [job.status, primaryNextStatus, role, inPendingReturn, pendingCompletionApproval])

  const handleQuickUrgencyChange = async (targetUrgency: Urgency) => {
    setOpenMenu(null)
    if (targetUrgency === job.urgency || changingUrgency) return
    setChangingUrgency(true)
    try {
      const res = await updateJob(job.id, { urgency: targetUrgency })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`เปลี่ยนความเร่งด่วนเป็น “${URGENCY_LABEL[targetUrgency]}” แล้ว`)
    } finally {
      setChangingUrgency(false)
    }
  }

  const handleRevertClick = () => {
    setOpenMenu(null)
    if (!previousStatus || changingStatusTo || isClosing || revertingStatus) return
    if (inPendingReturn || job.status === 'COMPLETED') {
      if (inPendingReturn && !canRevertFromPendingReturn(role)) {
        toast.error('เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่ย้อนสถานะจากรอส่งเครื่องคืนได้')
        return
      }
      if (job.status === 'COMPLETED' && !isAdmin) {
        toast.error('เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่ย้อนสถานะจากซ่อมสำเร็จได้')
        return
      }
      setRevertDialogOpen(true)
      return
    }
    void handleRevertStatus('ย้อนสถานะกลับจากหน้าใบงาน')
  }

  const handleRevertStatus = async (reasonNote: string, targetStatus?: JobStatus) => {
    const dest = targetStatus || previousStatus
    if (!dest || changingStatusTo || isClosing || revertingStatus) return
    setRevertingStatus(true)
    try {
      const res = await changeStatus(
        job.id,
        dest as DomainJobStatus,
        `↩️ ย้อนสถานะกลับจาก “${getStatusLabel(job.status)}” เป็น “${getStatusLabel(dest)}” (${reasonNote})`,
      )
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`ย้อนสถานะกลับเป็น “${getStatusLabel(dest)}” แล้ว`)
      setRevertDialogOpen(false)
    } finally {
      setRevertingStatus(false)
    }
  }

  const handleQuickStatusChange = async (targetStatus: JobStatus) => {
    setOpenMenu(null)
    if (changingStatusTo || isClosing || revertingStatus) return

    if (targetStatus === 'CANCELLED') {
      setCancelDialogOpen(true)
      return
    }

    if (targetStatus === 'PENDING_RETURN') {
      if (!canEnterPendingReturn(job)) {
        toast.error('ต้องบันทึกผลซ่อมสำเร็จ หรือระบุว่าลูกค้าไม่อนุมัติซ่อมก่อนเข้า “รอส่งเครื่องคืน”')
        repairNotesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return
      }
      setPendingReturnDialogOpen(true)
      return
    }

    if (targetStatus === 'COMPLETED') {
      setCompleteDialogOpen(true)
      return
    }

    setChangingStatusTo(targetStatus)
    try {
      const approvesRepair =
        job.status === 'WAITING_APPROVAL' &&
        (targetStatus === 'IN_PROGRESS' || targetStatus === 'WAITING_PARTS')

      if (approvesRepair) {
        const upd = await updateJob(job.id, {
          repairApprovedAt: new Date().toISOString(),
        } as Record<string, unknown>)
        if (!upd.ok) {
          toast.error(upd.error)
          return
        }
      }

      const res = await changeStatus(job.id, targetStatus as DomainJobStatus)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(
        approvesRepair
          ? `บันทึกว่าลูกค้าอนุมัติซ่อมแล้ว และเปลี่ยนสถานะเป็น “${getStatusLabel(targetStatus)}”`
          : `เปลี่ยนสถานะเป็น “${getStatusLabel(targetStatus)}” แล้ว`,
      )
    } finally {
      setChangingStatusTo(null)
    }
  }

  const buildJobPartQuoteLines = React.useCallback((): QuoteLineItem[] => {
    return (job.parts || [])
      .filter((p) => p.qty > 0)
      .map((p, idx) => {
        const inv = inventory.find((x) => x.id === p.partId)
        const priceObj = inv as { price?: number; sellPrice?: number; cost?: number } | undefined
        const basePrice = Number(priceObj?.price ?? priceObj?.sellPrice ?? priceObj?.cost ?? 0)
        return {
          id: `job-part-${p.partId}-${idx}`,
          source: 'JOB_PART',
          description: inv ? `${inv.name} (${inv.code})` : 'ค่าอะไหล่',
          qty: p.qty,
          unit: inv?.unit || 'ชิ้น',
          unitPrice: basePrice > 0 ? basePrice : 0,
        }
      })
  }, [job.parts, inventory])

  const mergeJobPartLines = React.useCallback((prev: QuoteLineItem[], latestPartLines: QuoteLineItem[]) => {
    const manualLines = prev.filter((l) => l.source !== 'JOB_PART')
    return [...latestPartLines, ...manualLines]
  }, [])

  const openQuoteDialog = () => {
    setOpenMenu(null)
    const latestPartLines = buildJobPartQuoteLines()

    if (quoteLines.length === 0) {
      const serviceRow: QuoteLineItem = {
        id: `service-${Date.now()}`,
        source: 'SERVICE',
        description: `ค่าบริการตรวจเช็กและซ่อมบำรุง (${jobItems.map((it) => it.machineType).join(', ')})`,
        qty: 1,
        unit: 'งาน',
        unitPrice: 500,
      }
      setQuoteLines([...latestPartLines, serviceRow])
    } else {
      setQuoteLines((prev) => mergeJobPartLines(prev, latestPartLines))
    }
    setQuoteOpen(true)
  }

  const handleSyncJobPartsToQuote = () => {
    const latestPartLines = buildJobPartQuoteLines()
    setQuoteLines((prev) => mergeJobPartLines(prev, latestPartLines))
    toast.success(`อัปเดตรายการอะไหล่จากใบงานแล้ว (${latestPartLines.length} รายการ)`)
  }

  const handleAddStockToQuote = () => {
    if (!quoteStockPartId) {
      toast.error('กรุณาเลือกอะไหล่จากสต๊อกก่อน')
      return
    }
    const inv = inventory.find((x) => x.id === quoteStockPartId)
    if (!inv) return
    const priceObj = inv as { price?: number; sellPrice?: number; cost?: number }
    const unitPrice = Number(priceObj.price ?? priceObj.sellPrice ?? priceObj.cost ?? 0)
    setQuoteLines((prev) => [
      ...prev,
      {
        id: `stock-${inv.id}-${Date.now()}`,
        source: 'CUSTOM',
        description: `${inv.name} (${inv.code})`,
        qty: 1,
        unit: inv.unit || 'ชิ้น',
        unitPrice: unitPrice > 0 ? unitPrice : 0,
      },
    ])
    setQuoteStockPartId('')
    toast.success(`เพิ่ม "${inv.name}" ลงในใบเสนอราคาแล้ว`)
  }

  const quoteSubtotal = quoteLines.reduce(
    (sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0),
    0,
  )
  const quoteVatAmount = quoteVat ? quoteSubtotal * 0.07 : 0
  const quoteGrandTotal = quoteSubtotal + quoteVatAmount

  const historyList =
    Array.isArray(job.history) && job.history.length > 0
      ? [...job.history].reverse()
      : [
          {
            id: 'init',
            from: null,
            to: job.status,
            at: job.receivedAt,
            by: (job as RepairJob & { receivedBy?: string }).receivedBy,
            note: 'รับแจ้งงานซ่อมเข้าระบบ',
          },
        ]

  const handlePrintField = () => {
    setOpenMenu(null)
    setPrintRequest({ mode: 'FIELD', seq: Date.now() })
  }

  const handlePrintQuote = () => {
    setQuoteOpen(false)
    setPrintRequest({ mode: 'QUOTE', seq: Date.now() })
  }

  const handleCopyTechLine = async () => {
    setOpenMenu(null)
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://soundstar-service-02.netlify.app'
    const jobUrl = `${origin}/jobs/${job.id}`
    const apptText = apptAt ? fmtDateTime(apptAt) : 'ยังไม่ระบุนัด'
    const returnText = returnApptAt ? fmtDateTime(returnApptAt) : null

    const itemsLines = jobItems.flatMap((it, idx) => {
      const bm = formatBrandModel(it)
      const snPart = it.serialNo && it.serialNo.trim() !== '-' ? ` (S/N: ${it.serialNo.trim()})` : ''
      const prefix = jobItems.length > 1 ? `เครื่องที่ ${idx + 1}: ` : 'เครื่องซ่อม: '
      return [
        `🧺 ${prefix}${bm} (${it.machineType})${snPart}`,
        `⚠️ อาการเสีย: ${it.symptom}`,
        ...(it.details ? [`📋 รายละเอียด: ${it.details}`] : []),
      ]
    })

    const warrantyAlertLine =
      warrantyMatches.length > 0
        ? [
            `🛡️ แจ้งเตือนประกัน 30 วัน: เคยซ่อมเสร็จในใบงาน ${warrantyMatches[0].job.jobNo} (${
              warrantyMatches[0].daysAgo === 0 ? 'วันนี้' : `${warrantyMatches[0].daysAgo} วันที่แล้ว`
            })`,
          ]
        : []

    const contact = (job as RepairJob & { contactName?: string }).contactName
    const message = [
      `🚨🚨 แจ้งงานซ่อม · Hatyai Soundstar${jobItems.length > 1 ? ` (${jobItems.length} เครื่อง)` : ''} 🚨🚨`,
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      `เลขที่ใบงาน: ${job.jobNo} (${getStatusLabel(job.status)} · ${elapsedInfo.label})`,
      ...warrantyAlertLine,
      `ความเร่งด่วน: ${URGENCY_LABEL[job.urgency || 'MEDIUM']} | นัดเข้าหน้างาน: ${apptText} (${FIELD_VISIT_STATUS_LABEL[fieldVisitStatus]})`,
      ...(returnText ? [`📦 นัดส่งเครื่องคืน: ${returnText}${returnApptNote ? ` (${returnApptNote})` : ''}`] : []),
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      `👤 ลูกค้า: ${job.customerName}${contact ? ` (ติดต่อ: ${contact})` : ''}`,
      `📞 โทร: ${job.phone}`,
      `📍 ที่อยู่: ${(job as RepairJob & { address?: string }).address || '-'}`,
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      ...itemsLines,
      ...(job.notes ? [`┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`, `📝 หมายเหตุ: ${job.notes}`] : []),
      ``,
      `🔗 ดูรายละเอียด/อัปเดตงาน: ${jobUrl}`,
    ].join('\n')

    try {
      await navigator.clipboard.writeText(message)
      setCopiedLine(true)
      toast.success('คัดลอกข้อความแจ้งช่างแล้ว นำไปวางใน LINE ได้ทันที')
      window.setTimeout(() => setCopiedLine(false), 3000)
    } catch {
      toast.error('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาลองใหม่อีกครั้ง')
    }
  }

  const handleReturnPart = async (partId: string, qty: number, partName: string, idx: number) => {
    const confirmed = window.confirm(
      `ยืนยันคืนอะไหล่ "${partName}" จำนวน ${qty} ชิ้น กลับเข้าสต๊อกสำหรับใบงาน ${job.jobNo}?`,
    )
    if (!confirmed) return
    setReturningPartIdx(idx)
    try {
      const res = await moveStock({
        partId,
        type: 'IN',
        qty,
        jobId: job.id,
        note: `คืนอะไหล่จากใบงาน ${job.jobNo}`,
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`คืน ${partName} × ${qty} เข้าสต๊อกแล้ว (คงเหลือ ${res.value.balanceAfter})`)
    } finally {
      setReturningPartIdx(null)
    }
  }

  const contactName = (job as RepairJob & { contactName?: string }).contactName
  const addressText = (job as RepairJob & { address?: string }).address || ''
  const receivedBy = (job as RepairJob & { receivedBy?: string }).receivedBy || ''
  const noteText = (job as RepairJob & { note?: string }).note ?? job.notes ?? ''
  const photosCount = (job as RepairJob & { photos?: number }).photos || 0

  return (
    <div className="mx-auto max-w-4xl print:m-0 print:w-full print:max-w-none print:p-0">
      <div className="print:hidden">
        <div className="no-print mb-4 flex items-center justify-between gap-2">
          <Link
            to="/jobs"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> กลับไปรายการงานซ่อม
          </Link>
        </div>

        {pendingCompletionApproval && (
          <div className="mb-4 rounded-2xl border border-sky-300 bg-sky-50 px-4 py-3 text-xs text-sky-950">
            ส่งคำขอปิดงานแล้ว — อยู่ระหว่างรอตรวจรับและอนุมัติปิดงานที่หน้า{' '}
            <Link to="/approvals" className="font-bold underline">
              ศูนย์อนุมัติงาน
            </Link>
          </div>
        )}

        {latestRevisionNote && (
          <div className="mb-4 rounded-2xl border border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <p className="font-bold">ใบงานนี้ถูกส่งกลับแก้ไขจากศูนย์อนุมัติงาน</p>
            <p className="mt-0.5">{latestRevisionNote}</p>
          </div>
        )}

        {warrantyMatches.length > 0 && (
          <div className="mb-4 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 text-amber-950 shadow-xs">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                <ShieldCheck className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 text-xs">
                <p className="text-sm font-bold text-amber-900">
                  แจ้งเตือน: ลูกค้ารายนี้อยู่ในระยะรับประกันอะไหล่ 1 เดือน (30 วัน)
                </p>
                <p className="mt-0.5 text-amber-900/90">
                  พบประวัติปิดงานซ่อมล่าสุดเมื่อ{' '}
                  <strong>{fmtDateTime(warrantyMatches[0].completedAt)}</strong> (ผ่านมา{' '}
                  <strong>{warrantyMatches[0].daysAgo} วัน</strong> · เหลือประกันอีก{' '}
                  <strong>{warrantyMatches[0].remainingDays} วัน</strong>)
                </p>
              </div>
            </div>
          </div>
        )}

        <div
          ref={menuContainerRef}
          className="ticket-edge relative mb-4 overflow-visible rounded-2xl bg-sidebar p-4 text-sidebar-accent-foreground sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-ticket text-xl font-bold tracking-wide text-sidebar-primary">{job.jobNo}</p>
              <h1 className="mt-0.5 font-display text-3xl font-bold tracking-tight">{job.customerName}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-sidebar-foreground/80">
                <span>
                  รับแจ้ง {fmtDateTime(job.receivedAt)} {receivedBy ? `· โดย ${profileName(receivedBy)}` : ''}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-semibold',
                    elapsedInfo.tone === 'danger' && 'bg-destructive text-white',
                    elapsedInfo.tone === 'warn' && 'bg-amber-400 text-amber-950',
                    elapsedInfo.tone === 'done' && 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40',
                    elapsedInfo.tone === 'return' && 'bg-indigo-400/25 text-indigo-100 ring-1 ring-indigo-300/40',
                    elapsedInfo.tone === 'normal' && 'bg-sidebar-accent text-sidebar-foreground',
                  )}
                >
                  {elapsedInfo.label}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                status={job.status as DomainJobStatus}
                className="whitespace-nowrap px-3 py-1 text-sm font-semibold"
              />

              {pendingCompletionApproval && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-300 bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900">
                  รอตรวจรับปิดงาน
                </span>
              )}

              {inPendingReturn && returnReason && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold',
                    returnReason === 'REPAIR_DONE'
                      ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                      : 'border-rose-300 bg-rose-100 text-rose-900',
                  )}
                >
                  {returnReason === 'REPAIR_DONE' ? (
                    <CheckCircle2 className="size-3.5 text-emerald-700" />
                  ) : (
                    <XCircle className="size-3.5 text-rose-700" />
                  )}
                  {RETURN_REASON_LABEL[returnReason]}
                </span>
              )}

              {repairApprovedAt && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                  <CheckCircle2 className="size-3.5 text-emerald-700" />
                  ลูกค้าอนุมัติซ่อม
                </span>
              )}

              {canEditCustomer && !closed ? (
                <div className="relative">
                  <button
                    type="button"
                    disabled={changingUrgency}
                    aria-expanded={openMenu === 'URGENCY'}
                    aria-haspopup="menu"
                    onClick={() => setOpenMenu((prev) => (prev === 'URGENCY' ? null : 'URGENCY'))}
                    className={cn(
                      'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60',
                      job.urgency === 'URGENT' || job.urgency === 'HIGH'
                        ? 'bg-destructive text-white'
                        : 'bg-sidebar-accent text-sidebar-accent-foreground',
                    )}
                  >
                    <span>{changingUrgency ? 'กำลังบันทึก...' : URGENCY_LABEL[job.urgency || 'MEDIUM']}</span>
                    <ChevronDown
                      className={cn('size-3.5 transition-transform', openMenu === 'URGENCY' && 'rotate-180')}
                    />
                  </button>

                  {openMenu === 'URGENCY' && (
                    <div
                      role="menu"
                      className="absolute left-0 top-full z-50 mt-1.5 w-48 origin-top-left rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg sm:left-auto sm:right-0 sm:origin-top-right"
                    >
                      <p className="px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">เปลี่ยนความเร่งด่วน</p>
                      {(Object.keys(URGENCY_LABEL) as Urgency[]).map((u) => {
                        const isActive = u === job.urgency
                        const isHigh = u === 'URGENT' || u === 'HIGH'
                        return (
                          <button
                            key={u}
                            type="button"
                            role="menuitem"
                            onClick={() => void handleQuickUrgencyChange(u)}
                            className={cn(
                              'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted',
                              isActive && 'bg-muted/70 font-semibold',
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <span className={cn('size-2 rounded-full', isHigh ? 'bg-destructive' : 'bg-slate-400')} />
                              {URGENCY_LABEL[u]}
                            </span>
                            {isActive && <Check className="size-3.5 text-primary" />}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <div className="no-print mt-4 flex flex-wrap items-center gap-2">
            {primaryNextStatus && (canWork || isFrontDesk) ? (
              <div className="relative inline-flex items-center">
                <Button
                  type="button"
                  disabled={
                    Boolean(changingStatusTo) ||
                    isClosing ||
                    revertingStatus ||
                    (primaryNextStatus === 'COMPLETED' &&
                      role === 'TECH' &&
                      !inPendingReturn &&
                      pendingCompletionApproval)
                  }
                  onClick={() => void handleQuickStatusChange(primaryNextStatus)}
                  className={cn(
                    'bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90',
                    secondaryNextStatuses.length > 0 &&
                      'rounded-r-none border-r border-sidebar-primary-foreground/25 pr-3',
                  )}
                >
                  <span>{changingStatusTo === primaryNextStatus ? 'กำลังบันทึก...' : primaryButtonLabel}</span>
                  <ArrowRight className="ml-1.5 size-4" />
                </Button>

                {secondaryNextStatuses.length > 0 && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-expanded={openMenu === 'STATUS'}
                      aria-haspopup="menu"
                      disabled={Boolean(changingStatusTo) || isClosing || revertingStatus}
                      onClick={() => setOpenMenu((prev) => (prev === 'STATUS' ? null : 'STATUS'))}
                      className="rounded-l-none px-2.5 text-xs font-semibold"
                    >
                      <span>สถานะอื่น</span>
                      <ChevronDown
                        className={cn('ml-1 size-4 transition-transform', openMenu === 'STATUS' && 'rotate-180')}
                      />
                    </Button>

                    {openMenu === 'STATUS' && (
                      <>
                        <div className="fixed inset-0 z-40 bg-black/40 sm:hidden" onClick={() => setOpenMenu(null)} />
                        <div
                          role="menu"
                          className={cn(
                            'z-50 border border-border bg-popover p-2 text-popover-foreground shadow-xl',
                            'fixed inset-x-0 bottom-0 rounded-t-2xl sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-1.5 sm:w-72 sm:rounded-xl sm:p-1.5 sm:shadow-lg',
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between px-2 py-1 sm:px-2.5">
                            <p className="text-[11px] font-semibold text-muted-foreground">เปลี่ยนสถานะใบงาน</p>
                            <button
                              type="button"
                              onClick={() => setOpenMenu(null)}
                              className="rounded-md p-1 text-muted-foreground hover:bg-muted sm:hidden"
                              aria-label="ปิดเมนูสถานะ"
                            >
                              <X className="size-4" />
                            </button>
                          </div>

                          {normalSecondaryStatuses.map((s) => (
                            <button
                              key={s}
                              type="button"
                              role="menuitem"
                              onClick={() => void handleQuickStatusChange(s)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted sm:py-2"
                            >
                              <span className="font-semibold">
                                {s === 'COMPLETED' && role === 'TECH' && !inPendingReturn
                                  ? 'ส่งขออนุมัติปิดงาน'
                                  : getStatusLabel(s)}
                              </span>
                              <span className="shrink-0 text-[11px] text-primary">
                                {s === 'PENDING_RETURN'
                                  ? 'ระบุนัดคืน (ถ้ามี)...'
                                  : s === 'COMPLETED'
                                    ? role === 'TECH' && !inPendingReturn
                                      ? 'ส่งตรวจรับ...'
                                      : 'ยืนยันปิดงาน...'
                                    : 'เปลี่ยนทันที →'}
                              </span>
                            </button>
                          ))}

                          {riskySecondaryStatuses.length > 0 && (
                            <>
                              <div className="my-1.5 border-t border-border" />
                              {riskySecondaryStatuses.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void handleQuickStatusChange(s)}
                                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 sm:py-2"
                                >
                                  <span className="font-semibold">{getStatusLabel(s)}</span>
                                  <span className="shrink-0 text-[11px]">ระบุเหตุผล...</span>
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            ) : null}

            <div className="relative">
              <Button
                type="button"
                variant="secondary"
                aria-expanded={openMenu === 'ACTION'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((prev) => (prev === 'ACTION' ? null : 'ACTION'))}
              >
                {copiedLine ? (
                  <Check className="mr-1.5 size-4 text-emerald-600" />
                ) : (
                  <MoreHorizontal className="mr-1.5 size-4" />
                )}
                {copiedLine ? 'คัดลอกแจ้งช่างแล้ว!' : 'การดำเนินการ'}
                <ChevronDown
                  className={cn('ml-1.5 size-4 transition-transform', openMenu === 'ACTION' && 'rotate-180')}
                />
              </Button>

              {openMenu === 'ACTION' && (
                <div
                  role="menu"
                  className="absolute left-0 z-40 mt-1.5 w-64 origin-top-left rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
                >
                  {canWork && !closed && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null)
                        setPartOpen(true)
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted"
                    >
                      <PackageMinus className="size-4 text-primary" />
                      <span>เบิกอะไหล่</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null)
                      setCallLogOpen(true)
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted"
                  >
                    <PhoneCall className="size-4 text-blue-600" />
                    <span>บันทึกการโทรติดตาม</span>
                  </button>

                  {canRevertStatus && previousStatus && (
                    <>
                      <div className="my-1 border-t border-border" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={revertingStatus || Boolean(changingStatusTo) || isClosing}
                        onClick={handleRevertClick}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-amber-700 transition-colors hover:bg-amber-50 disabled:opacity-50"
                      >
                        <Undo2 className="size-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {revertingStatus ? 'กำลังย้อนสถานะ...' : 'ย้อนสถานะก่อนหน้า'}
                          </p>
                          <p className="truncate text-[10px] text-amber-700/80">
                            กลับเป็น: {getStatusLabel(previousStatus)}
                          </p>
                        </div>
                      </button>
                    </>
                  )}

                  <div className="my-1 border-t border-border" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleCopyTechLine()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#059b43] transition-colors hover:bg-emerald-50"
                  >
                    {copiedLine ? <Check className="size-4" /> : <Copy className="size-4" />}
                    <span>{copiedLine ? 'คัดลอกข้อความแล้ว!' : 'คัดลอกแจ้งช่างใน LINE'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <Button
                type="button"
                variant="secondary"
                aria-expanded={openMenu === 'PRINT'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((prev) => (prev === 'PRINT' ? null : 'PRINT'))}
              >
                <Printer className="mr-1.5 size-4" />
                พิมพ์เอกสาร
                <ChevronDown
                  className={cn('ml-1.5 size-4 transition-transform', openMenu === 'PRINT' && 'rotate-180')}
                />
              </Button>

              {openMenu === 'PRINT' && (
                <div
                  role="menu"
                  className="absolute left-0 z-40 mt-1.5 w-60 origin-top-left rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handlePrintField}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted"
                  >
                    <Wrench className="size-4 text-primary" />
                    <div>
                      <p className="font-semibold">พิมพ์ใบช่างออกหน้างาน</p>
                      <p className="text-[10px] text-muted-foreground">ฟอร์มตารางเต็ม + อะไหล่ (A4)</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openQuoteDialog}
                    className="mt-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted"
                  >
                    <FileText className="size-4 text-amber-600" />
                    <div>
                      <p className="font-semibold">พิมพ์ใบเสนอราคาซ่อม</p>
                      <p className="text-[10px] text-muted-foreground">ประเมินราคา + ช่องเซ็นอนุมัติ (A4)</p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="grid gap-4">
            <Panel
              title="ข้อมูลลูกค้าและสถานที่"
              action={
                canEditCustomer ? (
                  <div className="no-print flex flex-wrap items-center gap-1">
                    <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                      <Link to="/jobs/new" search={{ fromJobId: job.id }}>
                        <FilePlus2 className="mr-1 size-3.5" /> สร้างใบงานใหม่ (ลูกค้ารายนี้)
                      </Link>
                    </Button>
                    {!closed && (
                      <Button variant="ghost" size="sm" onClick={() => setEditCustomerOpen(true)} className="h-8 text-xs">
                        <Pencil className="mr-1 size-3.5" /> แก้ไขข้อมูล
                      </Button>
                    )}
                  </div>
                ) : undefined
              }
            >
              <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
                <Item
                  label="เบอร์โทรศัพท์"
                  value={
                    <a href={`tel:${job.phone}`} className="font-ticket text-primary hover:underline">
                      {job.phone}
                    </a>
                  }
                />
                <Item label="ผู้ติดต่อ" value={contactName} />
                <Item label="ที่อยู่ / สถานที่ติดตั้ง" value={addressText} wide />
                <Item
                  label={
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span>วันนัดเข้าหน้างาน</span>
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                          fieldVisitBadgeClass(fieldVisitStatus),
                        )}
                      >
                        {FIELD_VISIT_STATUS_LABEL[fieldVisitStatus]}
                      </span>
                    </span>
                  }
                  value={
                    apptAt ? (
                      <span className={cn(isOverdue(apptAt, job.status) && 'font-semibold text-destructive')}>
                        {fmtDateTime(apptAt)}
                        {isOverdue(apptAt, job.status) && ' (เกินนัด)'}
                      </span>
                    ) : isUnscheduledAssign ? (
                      <span className="whitespace-nowrap font-semibold text-rose-600">ยังไม่ระบุ</span>
                    ) : undefined
                  }
                />
                <Item
                  label="วันนัดส่งเครื่องคืน"
                  value={
                    returnApptAt ? (
                      <div>
                        <p className="font-medium text-foreground">{fmtDateTime(returnApptAt)}</p>
                        {returnApptNote && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{returnApptNote}</p>
                        )}
                      </div>
                    ) : returnApptNote ? (
                      <span className="text-muted-foreground">{returnApptNote}</span>
                    ) : (
                      <span className="text-muted-foreground">ยังไม่ระบุ</span>
                    )
                  }
                />
                <Item label="หมายเหตุ" value={noteText} wide />
              </dl>
              {photosCount > 0 && (
                <p className="no-print mt-3 flex items-center gap-2 rounded-lg bg-secondary/60 px-3 py-1.5 text-xs text-muted-foreground">
                  <Camera className="size-4" /> รูปภาพประกอบ {photosCount} รูป
                </p>
              )}
            </Panel>

            <Panel
              title={`รายการเครื่องซ่อม (${jobItems.length} เครื่อง)`}
              action={
                canEditCustomer && !closed ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditItemsOpen(true)}
                    className="no-print h-8 text-xs"
                  >
                    <Pencil className="mr-1 size-3.5" /> แก้ไขเครื่อง
                  </Button>
                ) : undefined
              }
            >
              <div className="grid gap-3">
                {jobItems.map((it, idx) => (
                  <div key={it.id} className="rounded-xl border border-border/80 bg-muted/25 p-3">
                    {jobItems.length > 1 && (
                      <div className="mb-2 flex items-center justify-between border-b border-border/60 pb-1.5">
                        <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                          เครื่องที่ {idx + 1} / {jobItems.length}
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">{it.machineType}</span>
                      </div>
                    )}
                    <dl className="grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                      <Item label="ประเภทเครื่อง" value={it.machineType} />
                      <Item label="ยี่ห้อ / รุ่น" value={formatBrandModel(it)} />
                      {it.serialNo && it.serialNo !== '-' && (
                        <Item label="หมายเลขเครื่อง (S/N)" value={<span className="font-ticket">{it.serialNo}</span>} />
                      )}
                      <Item
                        label="อาการเสีย"
                        value={<span className="font-semibold text-foreground">{it.symptom}</span>}
                        wide
                      />
                      {it.details && <Item label="รายละเอียดเพิ่มเติม" value={it.details} wide />}
                    </dl>
                  </div>
                ))}
              </div>
            </Panel>

            {symptomAnalyses.length > 0 && (
              <Panel
                title="วิเคราะห์อาการเสียเบื้องต้น (อัตโนมัติ)"
                action={
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                    <Sparkles className="size-3" /> Rule-Based
                  </span>
                }
              >
                <div className="grid gap-3">
                  {symptomAnalyses.map((item, idx) => (
                    <div key={idx} className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs">
                      <p className="font-bold text-foreground">{item.title}</p>
                      <p className="mt-1 text-muted-foreground">
                        สาเหตุที่เป็นไปได้: {item.possibleCauses.join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            <div ref={repairNotesRef}>
              <RepairNotes job={job} items={jobItems} editable={canWork && !closed} />
            </div>

            <Panel title="อะไหล่ที่ใช้">
              {(job.parts || []).length === 0 ? (
                <p className="text-xs text-muted-foreground">ยังไม่มีการเบิกอะไหล่สำหรับงานนี้</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {(job.parts || []).map((p, i) => {
                    const item = inventory.find((x) => x.id === p.partId)
                    return (
                      <li key={i} className="flex items-center justify-between gap-2 py-1.5">
                        <div>
                          <p className="font-medium">{item?.name || 'อะไหล่'}</p>
                          <p className="font-ticket text-[10px] text-muted-foreground">
                            {item?.code} {p.at ? `· ${fmtDateTime(p.at)}` : ''} {p.by ? `· ${profileName(p.by)}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-ticket">
                            × {p.qty} {item?.unit}
                          </span>
                          {canWork && !closed && p.qty > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={returningPartIdx === i}
                              onClick={() => void handleReturnPart(p.partId, p.qty, item?.name || 'อะไหล่', i)}
                              className="no-print h-7 px-2 text-[11px] text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                            >
                              <RotateCcw className="mr-1 size-3" />
                              {returningPartIdx === i ? 'กำลังคืน...' : 'คืนสต๊อก'}
                            </Button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid h-fit gap-4">
            <AssignPanel job={job} />
            <Panel
              title="ประวัติการทำงาน"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCallLogOpen(true)}
                  className="no-print h-7 px-2 text-[11px]"
                >
                  <PhoneCall className="mr-1 size-3" /> + บันทึกการโทร
                </Button>
              }
            >
              <ol className="relative ml-2 border-l-2 border-border pt-1">
                {historyList.map((h, i) => {
                  const isCallLog = Boolean(h.note?.startsWith('📞'))
                  const isRevertLog = Boolean(h.note?.startsWith('↩️'))
                  const isRevisionLog = Boolean(h.note?.includes('ส่งกลับแก้ไข'))
                  return (
                    <li key={h.id || i} className="relative pb-4 pl-4 last:pb-1">
                      <span
                        className={cn(
                          'absolute -left-[7px] top-1 size-3 rounded-full ring-4 ring-card',
                          isCallLog
                            ? 'bg-blue-500'
                            : isRevertLog || isRevisionLog
                              ? 'bg-amber-500'
                              : i === 0
                                ? 'bg-highlight'
                                : 'bg-border',
                        )}
                      />
                      <p className="text-xs font-semibold">
                        {isCallLog ? (
                          <span className="text-blue-700">บันทึกการโทรติดตามลูกค้า</span>
                        ) : isRevertLog ? (
                          <span className="text-amber-700">
                            ย้อนสถานะ: {h.from ? <>{getStatusLabel(h.from)} → </> : null}
                            {getStatusLabel(h.to)}
                          </span>
                        ) : (
                          <>
                            {h.from ? <>{getStatusLabel(h.from)} → </> : null}
                            {getStatusLabel(h.to)}
                          </>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {fmtDateTime(h.at)} {h.by ? `· ${profileName(h.by)}` : ''}
                      </p>
                      {h.note && (
                        <p
                          className={cn(
                            'mt-1 rounded-md px-2 py-1 text-[11px]',
                            isCallLog
                              ? 'border border-blue-200 bg-blue-50 text-blue-950'
                              : isRevertLog || isRevisionLog
                                ? 'border border-amber-200 bg-amber-50 text-amber-950'
                                : 'bg-muted text-foreground/80',
                          )}
                        >
                          {h.note}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ol>
            </Panel>
          </div>
        </div>
      </div>

      <PendingReturnDialog job={job} open={pendingReturnDialogOpen} onOpenChange={setPendingReturnDialogOpen} />
      <RevertPendingReturnDialog
        job={job}
        role={role}
        previousStatus={previousStatus}
        open={revertDialogOpen}
        onOpenChange={setRevertDialogOpen}
        submitting={revertingStatus}
        onConfirm={(dest, reason) => void handleRevertStatus(reason, dest)}
      />
      <CallLogDialog job={job} open={callLogOpen} onOpenChange={setCallLogOpen} />
      <EditCustomerDialog job={job} open={editCustomerOpen} onOpenChange={setEditCustomerOpen} />
      <EditItemsDialog job={job} items={jobItems} open={editItemsOpen} onOpenChange={setEditItemsOpen} />
      <CompleteJobDialog
        job={job}
        open={completeDialogOpen}
        onOpenChange={setCompleteDialogOpen}
        isClosing={isClosing}
        setIsClosing={setIsClosing}
      />
      <CancelJobDialog job={job} open={cancelDialogOpen} onOpenChange={setCancelDialogOpen} />
      <IssuePartDialog job={job} open={partOpen} onOpenChange={setPartOpen} />

      <Dialog open={quoteOpen} onOpenChange={setQuoteOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="size-5 text-primary" /> จัดทำใบเสนอราคา / ประเมินค่าซ่อม (
              <JobNo>QT-{job.jobNo}</JobNo>)
            </DialogTitle>
            <DialogDescription>
              ตรวจสอบหรือแก้ไขรายการอะไหล่และค่าบริการก่อนพิมพ์ใบเสนอราคาให้ลูกค้าอนุมัติ
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-foreground">รายการประเมินราคา ({quoteLines.length} รายการ)</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" variant="outline" size="sm" onClick={handleSyncJobPartsToQuote}>
                  ซิงก์อะไหล่จากใบงาน
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setQuoteLines((prev) => [
                      ...prev,
                      { id: `custom-${Date.now()}`, source: 'CUSTOM', description: '', qty: 1, unit: 'ชิ้น', unitPrice: 0 },
                    ])
                  }
                >
                  <Plus className="mr-1 size-3.5" /> เพิ่มรายการ
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                className="native-select flex-1 text-xs"
                value={quoteStockPartId}
                onChange={(e) => setQuoteStockPartId(e.target.value)}
              >
                <option value="">— เลือกอะไหล่จากสต๊อกเพื่อเพิ่ม —</option>
                {inventory.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.code} · {inv.name} (คงเหลือ {inv.onHand ?? inv.qty} {inv.unit})
                  </option>
                ))}
              </select>
              <Button type="button" variant="secondary" size="sm" onClick={handleAddStockToQuote}>
                เพิ่มจากสต๊อก
              </Button>
            </div>

            <div className="grid gap-2">
              {quoteLines.map((line, idx) => (
                <div
                  key={line.id}
                  className="grid grid-cols-[1fr_72px_96px_36px] items-center gap-2 rounded-lg border border-border p-2 text-xs"
                >
                  <Input
                    value={line.description}
                    onChange={(e) =>
                      setQuoteLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)),
                      )
                    }
                    placeholder="รายละเอียดรายการ"
                  />
                  <Input
                    type="number"
                    min={0}
                    value={line.qty}
                    onChange={(e) =>
                      setQuoteLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, qty: Number(e.target.value) || 0 } : row)),
                      )
                    }
                  />
                  <Input
                    type="number"
                    min={0}
                    value={line.unitPrice}
                    onChange={(e) =>
                      setQuoteLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-destructive"
                    onClick={() => setQuoteLines((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="ลบรายการ"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ยืนราคา (วัน)" htmlFor="quote-valid-days">
                <Input
                  id="quote-valid-days"
                  type="number"
                  min={1}
                  value={quoteValidDays}
                  onChange={(e) => setQuoteValidDays(Number(e.target.value) || 15)}
                />
              </Field>
              <label className="flex items-center gap-2 pt-6 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={quoteVat}
                  onChange={(e) => setQuoteVat(e.target.checked)}
                  className="size-4 rounded border-border"
                />
                คิดภาษีมูลค่าเพิ่ม (VAT 7%)
              </label>
            </div>

            <Field label="หมายเหตุใบเสนอราคา" htmlFor="quote-note">
              <Textarea id="quote-note" rows={2} value={quoteNote} onChange={(e) => setQuoteNote(e.target.value)} />
            </Field>

            <div className="rounded-xl border border-border bg-secondary/40 p-3 text-right text-xs">
              <p>รวมเป็นเงิน: {fmtMoney(quoteSubtotal)} บาท</p>
              {quoteVat && <p>ภาษีมูลค่าเพิ่ม 7%: {fmtMoney(quoteVatAmount)} บาท</p>}
              <p className="mt-1 text-base font-bold text-primary">
                ยอดสุทธิรวมทั้งสิ้น: {fmtMoney(quoteGrandTotal)} บาท
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setQuoteOpen(false)}>
              ปิด
            </Button>
            <Button type="button" onClick={handlePrintQuote}>
              <Printer className="mr-1.5 size-4" /> พิมพ์ใบเสนอราคา
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ฟอร์มตารางเต็มสำหรับพิมพ์ A4 1 หน้า */}
      <div
        ref={printSheetRef}
        className="print-sheet hidden print:block text-black"
        style={{
          fontSize: 'var(--p-fs, 11.5px)',
          lineHeight: 'var(--p-lh, 1.26)',
        }}
      >
        <table className="w-full table-fixed border-collapse border-b-2 border-black">
          <tbody>
            <tr>
              <td className="w-[58%] pr-3 align-top" style={{ paddingBottom: 'var(--p-pad, 7px)' }}>
                <div className="flex items-start gap-3">
                  {companyLogoSrc && (
                    <img
                      src={companyLogoSrc}
                      alt={company.nameTh || 'โลโก้บริษัท'}
                      style={{ height: 'var(--p-logo-h, 48px)' }}
                      className="max-w-[76px] w-auto shrink-0 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  )}
                  <div className="min-w-0 leading-snug">
                    <h1 className="text-[1.18em] font-bold tracking-tight">{company.nameTh}</h1>
                    {company.nameEn && <p className="text-[0.82em] text-neutral-700">{company.nameEn}</p>}
                    <p className="mt-0.5 text-[0.86em] text-neutral-800">{company.address || '-'}</p>
                    <p className="text-[0.84em] text-neutral-800">
                      โทร: {company.phone || company.phones || '-'}
                    </p>
                    {company.taxId && (
                      <p className="text-[0.84em] text-neutral-800">
                        เลขประจำตัวผู้เสียภาษี: <span className="font-ticket">{company.taxId}</span>
                      </p>
                    )}
                  </div>
                </div>
              </td>
              <td
                className="w-[42%] border border-black text-right align-top"
                style={{ padding: 'var(--p-cell-y, 5px) 10px' }}
              >
                <p className="text-[1em] font-bold">
                  {activePrintMode === 'QUOTE' ? 'ใบเสนอราคาซ่อม / QUOTATION' : 'ใบปฏิบัติงานซ่อมหน้างาน / JOB SHEET'}
                </p>
                <p className="mt-1 font-ticket text-[1.02em] font-semibold">
                  เลขที่: {activePrintMode === 'QUOTE' ? `QT-${job.jobNo}` : job.jobNo}
                </p>
                <p className="mt-0.5 text-[0.86em] text-neutral-800">รับแจ้ง: {fmtDateTime(job.receivedAt)}</p>
              </td>
            </tr>
          </tbody>
        </table>

        <table
          className="w-full table-fixed border-collapse border border-black"
          style={{ marginTop: 'var(--p-gap, 6px)' }}
        >
          <tbody>
            <tr className="break-inside-avoid">
              <th
                className="w-[15%] border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                ลูกค้า
              </th>
              <td className="w-[35%] break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                <span className="font-semibold">{job.customerName}</span>
                {contactName ? ` (${contactName})` : ''}
              </td>
              <th
                className="w-[16%] border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                สถานะ / ด่วน
              </th>
              <td className="w-[34%] break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {getStatusLabel(job.status)} · {URGENCY_LABEL[job.urgency || 'MEDIUM']}
              </td>
            </tr>
            <tr className="break-inside-avoid">
              <th
                className="border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                เบอร์โทร
              </th>
              <td className="border border-black font-ticket" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {job.phone || '-'}
              </td>
              <th
                className="border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                ช่างผู้รับผิดชอบ
              </th>
              <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {job.technicianId ? profileName(job.technicianId) : 'ยังไม่มอบหมาย'}
              </td>
            </tr>
            <tr className="break-inside-avoid">
              <th
                className="border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                นัดเข้าหน้างาน
              </th>
              <td className="border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {apptAt ? fmtDateTime(apptAt) : '-'}
              </td>
              <th
                className="border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                นัดส่งเครื่องคืน
              </th>
              <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {returnApptAt ? fmtDateTime(returnApptAt) : '-'}
                {returnApptNote ? ` (${returnApptNote})` : ''}
              </td>
            </tr>
            <tr className="break-inside-avoid">
              <th
                className="border border-black bg-neutral-100 text-left font-semibold"
                style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
              >
                ที่อยู่หน้างาน
              </th>
              <td colSpan={3} className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                {addressText || '-'}
              </td>
            </tr>
            {noteText && (
              <tr className="break-inside-avoid">
                <th
                  className="border border-black bg-neutral-100 text-left font-semibold"
                  style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
                >
                  หมายเหตุ
                </th>
                <td colSpan={3} className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                  {noteText}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <div style={{ marginTop: 'var(--p-gap, 6px)' }}>
          <p className="mb-1 text-[0.95em] font-bold">1. รายการเครื่องซ่อม ({jobItems.length} เครื่อง)</p>
          <table className="w-full table-fixed border-collapse border border-black">
            <thead>
              <tr className="bg-neutral-100 text-[0.9em]">
                <th className="w-[8%] border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                  ลำดับ
                </th>
                <th className="w-[17%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                  ประเภทเครื่อง
                </th>
                <th className="w-[22%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                  ยี่ห้อ / รุ่น
                </th>
                <th className="w-[20%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                  S/N
                </th>
                <th className="w-[33%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                  อาการเสียที่แจ้ง
                </th>
              </tr>
            </thead>
            <tbody>
              {jobItems.map((it, idx) => (
                <tr key={it.id} className="break-inside-avoid">
                  <td className="border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                    {idx + 1}
                  </td>
                  <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                    {it.machineType || '-'}
                  </td>
                  <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                    {formatBrandModel(it)}
                  </td>
                  <td className="break-all border border-black font-ticket" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                    {it.serialNo && it.serialNo !== '-' ? it.serialNo : '-'}
                  </td>
                  <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                    <p>{it.symptom || '-'}</p>
                    {it.details && <p className="text-[0.88em] text-neutral-700">รายละเอียด: {it.details}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {activePrintMode === 'QUOTE' ? (
          <>
            <div style={{ marginTop: 'var(--p-gap, 6px)' }}>
              <p className="mb-1 text-[0.95em] font-bold">2. รายการประเมินราคาซ่อม</p>
              <table className="w-full table-fixed border-collapse border border-black">
                <thead>
                  <tr className="bg-neutral-100 text-[0.9em]">
                    <th className="w-[8%] border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                      ลำดับ
                    </th>
                    <th className="w-[44%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      รายการ
                    </th>
                    <th className="w-[14%] border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      จำนวน
                    </th>
                    <th className="w-[17%] border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      ราคา/หน่วย
                    </th>
                    <th className="w-[17%] border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      รวมเงิน
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quoteLines.map((l, idx) => (
                    <tr key={l.id} className="break-inside-avoid">
                      <td className="border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                        {idx + 1}
                      </td>
                      <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                        {l.description || '-'}
                      </td>
                      <td className="border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                        {l.qty} {l.unit}
                      </td>
                      <td className="border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                        {fmtMoney(l.unitPrice)}
                      </td>
                      <td className="border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                        {fmtMoney(l.qty * l.unitPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <table
              className="w-full table-fixed border-collapse border border-black break-inside-avoid"
              style={{ marginTop: 'var(--p-gap, 6px)' }}
            >
              <tbody>
                <tr>
                  <td
                    className="w-[62%] whitespace-pre-line align-top text-[0.9em]"
                    style={{ padding: 'var(--p-pad, 7px)' }}
                  >
                    <p className="mb-0.5 font-bold">เงื่อนไขใบเสนอราคา (ยืนราคา {quoteValidDays} วัน)</p>
                    {quoteNote}
                  </td>
                  <td className="w-[38%] text-right align-top" style={{ padding: 'var(--p-pad, 7px)' }}>
                    <p>รวมเป็นเงิน: {fmtMoney(quoteSubtotal)} บาท</p>
                    {quoteVat && <p>ภาษีมูลค่าเพิ่ม 7%: {fmtMoney(quoteVatAmount)} บาท</p>}
                    <p className="mt-1 border-t border-black pt-1 text-[1.05em] font-bold">
                      ยอดสุทธิ: {fmtMoney(quoteGrandTotal)} บาท
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </>
        ) : (
          <>
            <div style={{ marginTop: 'var(--p-gap, 6px)' }}>
              <p className="mb-1 text-[0.95em] font-bold">2. รายการอะไหล่ที่ใช้ / วัสดุอุปกรณ์</p>
              <table className="w-full table-fixed border-collapse border border-black">
                <thead>
                  <tr className="bg-neutral-100 text-[0.9em]">
                    <th className="w-[8%] border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                      ลำดับ
                    </th>
                    <th className="w-[18%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      รหัสอะไหล่
                    </th>
                    <th className="w-[40%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      รายการอะไหล่ / รายละเอียด
                    </th>
                    <th className="w-[15%] border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      จำนวน
                    </th>
                    <th className="w-[19%] border border-black text-left" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                      หมายเหตุ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(job.parts || []).map((p, idx) => {
                    const inv = inventory.find((x) => x.id === p.partId)
                    return (
                      <tr key={`${p.partId}-${idx}`} className="break-inside-avoid">
                        <td className="border border-black text-center" style={{ padding: 'var(--p-cell-y, 4px) 4px' }}>
                          {idx + 1}
                        </td>
                        <td className="border border-black font-ticket" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                          {inv?.code || '-'}
                        </td>
                        <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                          {inv?.name || 'อะไหล่'}
                        </td>
                        <td className="border border-black text-right" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                          {p.qty} {inv?.unit || 'ชิ้น'}
                        </td>
                        <td className="border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                          เบิกจากระบบ
                        </td>
                      </tr>
                    )
                  })}
                  {Array.from({ length: Math.max(2, 5 - (job.parts || []).length) }).map((_, idx) => {
                    const rowNo = (job.parts || []).length + idx + 1
                    return (
                      <tr key={`blank-part-${idx}`} className="h-6 break-inside-avoid">
                        <td className="border border-black text-center">{rowNo}</td>
                        <td className="border border-black" />
                        <td className="border border-black" />
                        <td className="border border-black" />
                        <td className="border border-black" />
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ marginTop: 'var(--p-gap, 6px)' }}>
              <p className="mb-1 text-[0.95em] font-bold">3. บันทึกผลการตรวจสอบและผลการซ่อม</p>
              <table className="w-full table-fixed border-collapse border border-black">
                <tbody>
                  {jobItems.length > 1 ? (
                    jobItems.map((it, idx) => (
                      <tr key={it.id} className="break-inside-avoid">
                        <th
                          className="w-[26%] border border-black bg-neutral-100 text-left align-top font-semibold"
                          style={{ padding: 'var(--p-cell-y, 4px) 6px' }}
                        >
                          เครื่องที่ {idx + 1}/{jobItems.length}
                          <div className="break-words text-[0.86em] font-normal text-neutral-700">
                            {formatBrandModel(it)}
                            {it.serialNo && it.serialNo !== '-' ? ` · S/N: ${it.serialNo}` : ''}
                          </div>
                        </th>
                        <td className="w-[74%] break-words border border-black" style={{ padding: 'var(--p-cell-y, 4px) 6px' }}>
                          <div className="flex items-end gap-1.5">
                            <span className="shrink-0">ผลการตรวจสอบ:</span>
                            {it.diagnosis ? (
                              <span>{it.diagnosis}</span>
                            ) : (
                              <span className="mb-0.5 block h-3.5 flex-1 border-b border-dotted border-neutral-400" />
                            )}
                          </div>
                          <div className="mt-1 flex items-end gap-1.5">
                            <span className="shrink-0">วิธีแก้ไข:</span>
                            {it.resolution ? (
                              <span>{it.resolution}</span>
                            ) : (
                              <span className="mb-0.5 block h-3.5 flex-1 border-b border-dotted border-neutral-400" />
                            )}
                          </div>
                          <div className="mt-1 flex items-end gap-1.5">
                            <span className="shrink-0">ผลการซ่อม:</span>
                            {it.result ? (
                              <span>{it.result}</span>
                            ) : (
                              <span className="mb-0.5 block h-3.5 flex-1 border-b border-dotted border-neutral-400" />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <>
                      <tr className="break-inside-avoid">
                        <th
                          className="w-[22%] border border-black bg-neutral-100 text-left font-semibold"
                          style={{ padding: 'var(--p-cell-y, 5px) 8px' }}
                        >
                          ผลการตรวจสอบ
                        </th>
                        <td className="w-[78%] break-words border border-black" style={{ padding: 'var(--p-cell-y, 6px) 8px' }}>
                          {job.diagnosis || (
                            <span className="block h-4 w-full border-b border-dotted border-neutral-400" />
                          )}
                        </td>
                      </tr>
                      <tr className="break-inside-avoid">
                        <th
                          className="border border-black bg-neutral-100 text-left font-semibold"
                          style={{ padding: 'var(--p-cell-y, 5px) 8px' }}
                        >
                          วิธีแก้ไข
                        </th>
                        <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 6px) 8px' }}>
                          {job.resolution || (
                            <span className="block h-4 w-full border-b border-dotted border-neutral-400" />
                          )}
                        </td>
                      </tr>
                      <tr className="break-inside-avoid">
                        <th
                          className="border border-black bg-neutral-100 text-left font-semibold"
                          style={{ padding: 'var(--p-cell-y, 5px) 8px' }}
                        >
                          ผลการซ่อม
                        </th>
                        <td className="break-words border border-black" style={{ padding: 'var(--p-cell-y, 6px) 8px' }}>
                          {job.result || (
                            <span className="block h-4 w-full border-b border-dotted border-neutral-400" />
                          )}
                        </td>
                      </tr>
                    </>
                  )}
                  <tr className="break-inside-avoid">
                    <th
                      className="border border-black bg-neutral-100 text-left font-semibold"
                      style={{ padding: 'var(--p-cell-y, 5px) 8px' }}
                    >
                      สรุปสถานะ / ประกัน
                    </th>
                    <td className="border border-black text-[0.88em]" style={{ padding: 'var(--p-cell-y, 5px) 8px' }}>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                        <span>☐ ซ่อมสำเร็จ / ทดสอบผ่าน</span>
                        <span>☐ รออะไหล่เพิ่มเติม</span>
                        <span>☐ ลูกค้าไม่อนุมัติซ่อม</span>
                        <span>☐ รับประกันงานซ่อม 30 วัน</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        <table
          className="w-full table-fixed border-collapse border border-black text-center break-inside-avoid"
          style={{ marginTop: 'var(--p-gap, 6px)' }}
        >
          <tbody>
            <tr>
              <td className="w-1/2 border border-black" style={{ padding: 'var(--p-pad, 7px)' }}>
                <div className="mx-auto w-52 border-b border-black" style={{ paddingTop: 'var(--p-sig-gap, 22px)' }} />
                <p className="mt-1 font-semibold">ผู้รับมอบ / ช่างผู้ปฏิบัติงาน</p>
                <p className="text-[0.85em] text-neutral-700">วันที่ ......./......./....... เวลา ............</p>
              </td>
              <td className="w-1/2 border border-black" style={{ padding: 'var(--p-pad, 7px)' }}>
                <div className="mx-auto w-52 border-b border-black" style={{ paddingTop: 'var(--p-sig-gap, 22px)' }} />
                <p className="mt-1 font-semibold">
                  {activePrintMode === 'QUOTE' ? 'ผู้มีอำนาจอนุมัติ / ลูกค้า' : 'ผู้รับเครื่องคืน / ลูกค้า'}
                </p>
                <p className="text-[0.85em] text-neutral-700">วันที่ ......./......./....... เวลา ............</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function EditItemsDialog({
  job,
  items,
  open,
  onOpenChange,
}: {
  job: RepairJob
  items: NormalizedJobItem[]
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { updateJob } = useAppStore()
  const [draftItems, setDraftItems] = React.useState<NormalizedJobItem[]>([])
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setDraftItems(items.map((it) => ({ ...it })))
      setSaving(false)
    }
  }, [open, items])

  const patchItem = (idx: number, patch: Partial<NormalizedJobItem>) => {
    setDraftItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const addItem = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        id: `${job.id}-item-${Date.now()}`,
        machineType: prev[0]?.machineType || MACHINE_TYPES[0],
        brand: '',
        model: '',
        serialNo: '',
        symptom: '',
        details: '',
      },
    ])
  }

  const removeItem = (idx: number) => {
    setDraftItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)))
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            แก้ไขข้อมูลเครื่องซ่อม · <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
          <DialogDescription>
            แก้ไขประเภทเครื่อง ยี่ห้อ รุ่น หมายเลขเครื่อง (S/N) อาการเสีย หรือเพิ่ม/ลบเครื่องในใบงาน
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (saving) return
            const cleaned = draftItems.map((it) => ({
              ...it,
              machineType: it.machineType.trim() || '—',
              brand: it.brand.trim(),
              model: it.model.trim(),
              serialNo: it.serialNo?.trim() || undefined,
              symptom: it.symptom.trim(),
              details: it.details?.trim() || undefined,
            }))
            if (cleaned.some((it) => !it.symptom)) {
              toast.error('กรุณาระบุอาการเสียให้ครบทุกเครื่อง')
              return
            }

            setSaving(true)
            try {
              const first = cleaned[0]
              const payload: Record<string, unknown> = {
                items: cleaned,
                ...(first
                  ? {
                      machineType: first.machineType,
                      brand: first.brand,
                      model: first.model,
                      serialNo: first.serialNo ?? null,
                      symptom: first.symptom,
                    }
                  : {}),
              }
              const res = await updateJob(job.id, payload as Partial<RepairJob>)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success('บันทึกข้อมูลเครื่องซ่อมแล้ว')
              onOpenChange(false)
            } finally {
              setSaving(false)
            }
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              จำนวนเครื่อง: {draftItems.length} เครื่อง
            </span>
            <Button type="button" variant="outline" size="sm" onClick={addItem} disabled={saving}>
              <Plus className="mr-1 size-3.5" /> เพิ่มเครื่อง
            </Button>
          </div>

          {draftItems.map((it, idx) => (
            <div key={it.id} className="grid gap-2.5 rounded-xl border border-border bg-muted/25 p-3 text-xs">
              <div className="flex items-center justify-between">
                <p className="font-bold text-primary">เครื่องที่ {idx + 1}</p>
                {draftItems.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeItem(idx)}
                    disabled={saving}
                    className="h-7 px-2 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="mr-1 size-3.5" /> ลบเครื่อง
                  </Button>
                )}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="ประเภทเครื่อง" htmlFor={`edit-item-type-${it.id}`} required>
                  <Input
                    id={`edit-item-type-${it.id}`}
                    value={it.machineType}
                    onChange={(e) => patchItem(idx, { machineType: e.target.value })}
                    required
                  />
                </Field>
                <Field label="หมายเลขเครื่อง (S/N)" htmlFor={`edit-item-sn-${it.id}`}>
                  <Input
                    id={`edit-item-sn-${it.id}`}
                    value={it.serialNo ?? ''}
                    onChange={(e) => patchItem(idx, { serialNo: e.target.value })}
                  />
                </Field>
                <Field label="ยี่ห้อ" htmlFor={`edit-item-brand-${it.id}`}>
                  <Input
                    id={`edit-item-brand-${it.id}`}
                    value={it.brand}
                    onChange={(e) => patchItem(idx, { brand: e.target.value })}
                  />
                </Field>
                <Field label="รุ่น" htmlFor={`edit-item-model-${it.id}`}>
                  <Input
                    id={`edit-item-model-${it.id}`}
                    value={it.model}
                    onChange={(e) => patchItem(idx, { model: e.target.value })}
                  />
                </Field>
              </div>

              <Field label="อาการเสีย" htmlFor={`edit-item-symptom-${it.id}`} required>
                <Input
                  id={`edit-item-symptom-${it.id}`}
                  value={it.symptom}
                  onChange={(e) => patchItem(idx, { symptom: e.target.value })}
                  required
                />
              </Field>

              <Field label="รายละเอียดเพิ่มเติม" htmlFor={`edit-item-details-${it.id}`}>
                <Textarea
                  id={`edit-item-details-${it.id}`}
                  rows={2}
                  value={it.details ?? ''}
                  onChange={(e) => patchItem(idx, { details: e.target.value })}
                />
              </Field>
            </div>
          ))}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึก'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PendingReturnDialog({
  job,
  open,
  onOpenChange,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { changeStatus, updateJob } = useAppStore()
  const [reason, setReason] = React.useState<ReturnReason>(() => detectReturnReason(job))
  const [returnAt, setReturnAt] = React.useState('')
  const [returnNote, setReturnNote] = React.useState('')
  const [note, setNote] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setReason(detectReturnReason(job))
      setReturnAt(toLocalDateTimeInput(getReturnAppointmentAt(job)))
      setReturnNote(getReturnAppointmentNote(job) ?? '')
      setNote('')
      setSubmitting(false)
    }
  }, [open, job])

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            เปลี่ยนเป็น “รอส่งเครื่องคืน” · <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
          <DialogDescription>
            เลือกเหตุผลการรอคืน และระบุวันนัดส่งเครื่องคืนแบบไม่บังคับ (ไม่กระทบวันนัดเข้าหน้างาน)
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (submitting) return
            setSubmitting(true)
            try {
              const normalizedReturnAt = returnAt.trim()
                ? new Date(returnAt.trim()).toISOString()
                : null
              const normalizedReturnNote = returnNote.trim() || null

              const upd = await updateJob(job.id, {
                returnReason: reason,
                return_reason: reason,
                returnAppointmentAt: normalizedReturnAt,
                return_appointment_at: normalizedReturnAt,
                returnAppointmentNote: normalizedReturnNote,
                return_appointment_note: normalizedReturnNote,
              } as Record<string, unknown>)
              if (!upd.ok) {
                toast.error(upd.error)
                return
              }
              const historyNote = `${RETURN_REASON_LABEL[reason]}${note.trim() ? ` · ${note.trim()}` : ''}`
              const res = await changeStatus(job.id, 'PENDING_RETURN' as DomainJobStatus, historyNote)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success(`เปลี่ยนเป็น “รอส่งเครื่องคืน (${RETURN_REASON_LABEL[reason]})” แล้ว`)
              onOpenChange(false)
            } finally {
              setSubmitting(false)
            }
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setReason('REPAIR_DONE')}
              className={cn(
                'rounded-xl border p-3 text-left text-xs transition-colors',
                reason === 'REPAIR_DONE'
                  ? 'border-emerald-500 bg-emerald-50 font-bold text-emerald-900'
                  : 'border-border bg-muted/30 text-muted-foreground hover:bg-muted',
              )}
            >
              <p className="text-sm">ซ่อมเสร็จรอคืน</p>
              <p className="mt-0.5 text-[11px] font-normal">ซ่อมเสร็จแล้ว รอส่งมอบ</p>
            </button>
            <button
              type="button"
              onClick={() => setReason('NOT_APPROVED')}
              className={cn(
                'rounded-xl border p-3 text-left text-xs transition-colors',
                reason === 'NOT_APPROVED'
                  ? 'border-rose-500 bg-rose-50 font-bold text-rose-900'
                  : 'border-border bg-muted/30 text-muted-foreground hover:bg-muted',
              )}
            >
              <p className="text-sm">ไม่อนุมัติซ่อมรอคืน</p>
              <p className="mt-0.5 text-[11px] font-normal">ลูกค้าไม่ซ่อม รอคืนเครื่อง</p>
            </button>
          </div>

          <Field label="วันนัดส่งเครื่องคืน (ไม่บังคับ)" htmlFor="pending-return-at">
            <div className="flex items-center gap-2">
              <Input
                id="pending-return-at"
                type="datetime-local"
                value={returnAt}
                onChange={(e) => setReturnAt(e.target.value)}
                disabled={submitting}
              />
              {returnAt && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReturnAt('')}
                  disabled={submitting}
                >
                  ล้าง
                </Button>
              )}
            </div>
          </Field>

          <Field label="หมายเหตุส่งคืน / สถานที่ส่งคืน (ไม่บังคับ)" htmlFor="pending-return-place-note">
            <Input
              id="pending-return-place-note"
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
              placeholder="เช่น ส่งที่บ้านลูกค้าช่วงเช้า, ฝากนิติ"
              disabled={submitting}
            />
          </Field>

          <Field label="หมายเหตุประวัติสถานะ (ถ้ามี)" htmlFor="pending-return-note">
            <Textarea
              id="pending-return-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น นัดลูกค้ารับช่วงบ่าย หรือแจ้งผลประเมินแล้ว"
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'กำลังบันทึก...' : 'ยืนยันรอส่งเครื่องคืน'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RevertPendingReturnDialog({
  job,
  role,
  previousStatus,
  open,
  onOpenChange,
  submitting,
  onConfirm,
}: {
  job: RepairJob
  role: string
  previousStatus: JobStatus | null
  open: boolean
  onOpenChange: (v: boolean) => void
  submitting: boolean
  onConfirm: (dest: JobStatus, reason: string) => void
}) {
  const isCompletedJob = job.status === 'COMPLETED'
  const canRevertHere = isCompletedJob ? role === 'ADMIN' : canRevertFromPendingReturn(role)
  const candidates = React.useMemo(() => {
    const list: JobStatus[] = []
    if (previousStatus && !isPendingReturn(previousStatus) && previousStatus !== 'COMPLETED') {
      list.push(previousStatus)
    }
    for (const c of REVERT_FALLBACK_CANDIDATES) {
      if (!list.includes(c)) list.push(c)
    }
    return list
  }, [previousStatus])

  const [dest, setDest] = React.useState<JobStatus>(candidates[0] || 'IN_PROGRESS')
  const [reason, setReason] = React.useState('')

  React.useEffect(() => {
    if (open) {
      setDest(candidates[0] || 'IN_PROGRESS')
      setReason('')
    }
  }, [open, candidates])

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            ย้อนสถานะจาก “{getStatusLabel(job.status)}” · <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
          <DialogDescription>
            {canRevertHere
              ? 'ยืนยันสิทธิ์ผู้ดูแลระบบ (ADMIN) จากเซสชันแล้ว ไม่ต้องกรอก PIN ซ้ำ'
              : isCompletedJob
                ? 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่ย้อนสถานะจากซ่อมสำเร็จได้'
                : 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่ย้อนสถานะจากรอส่งเครื่องคืนได้'}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!canRevertHere) {
              toast.error('ไม่มีสิทธิ์ย้อนสถานะ')
              return
            }
            const trimmed = reason.trim()
            if (!trimmed) {
              toast.error('กรุณาระบุเหตุผลการย้อนสถานะ')
              return
            }
            onConfirm(dest, trimmed)
          }}
        >
          <Field label="ย้อนกลับไปสถานะ" htmlFor="revert-dest">
            <select
              id="revert-dest"
              className="native-select"
              value={dest}
              onChange={(e) => setDest(e.target.value as JobStatus)}
              disabled={!canRevertHere || submitting}
            >
              {candidates.map((c) => (
                <option key={c} value={c}>
                  {getStatusLabel(c)}
                </option>
              ))}
            </select>
          </Field>

          <Field label="เหตุผลการย้อนสถานะ" htmlFor="revert-reason" required>
            <Textarea
              id="revert-reason"
              rows={3}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ลูกค้าเปลี่ยนใจขอซ่อมต่อ / พบจุดเสียเพิ่มเติม"
              disabled={!canRevertHere || submitting}
              required
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
              ปิด
            </Button>
            <Button type="submit" disabled={!canRevertHere || submitting || !reason.trim()}>
              {submitting ? 'กำลังย้อนสถานะ...' : 'ยืนยันย้อนสถานะ (ADMIN)'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Item({ label, value, wide }: { label: React.ReactNode; value?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && 'sm:col-span-2')}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{value || '—'}</dd>
    </div>
  )
}

function CallLogDialog({ job, open, onOpenChange }: { job: RepairJob; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { changeStatus } = useAppStore()
  const [callNote, setCallNote] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setCallNote('')
      setSubmitting(false)
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>บันทึกการโทรติดตามลูกค้า</DialogTitle>
          <DialogDescription>
            โทรหา <span className="font-semibold text-foreground">{job.customerName}</span> ({job.phone})
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (submitting) return
            const trimmed = callNote.trim()
            if (!trimmed) {
              toast.error('กรุณาระบุรายละเอียดผลการโทรติดต่อ')
              return
            }
            setSubmitting(true)
            try {
              const res = await changeStatus(job.id, job.status as DomainJobStatus, `📞 ${trimmed}`)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success('บันทึกประวัติการโทรเรียบร้อยแล้ว')
              setCallNote('')
              onOpenChange(false)
            } finally {
              setSubmitting(false)
            }
          }}
        >
          <div className="flex flex-wrap gap-1.5">
            {CALL_LOG_TEMPLATES.map((tpl) => (
              <button
                key={tpl}
                type="button"
                disabled={submitting}
                onClick={() => setCallNote(tpl)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px]',
                  callNote === tpl ? 'border-blue-500 bg-blue-50 font-semibold text-blue-900' : 'border-border bg-muted/50',
                )}
              >
                {tpl}
              </button>
            ))}
          </div>
          <Field label="รายละเอียดผลการโทร" htmlFor="call-log-note" required>
            <Textarea
              id="call-log-note"
              rows={3}
              value={callNote}
              onChange={(e) => setCallNote(e.target.value)}
              disabled={submitting}
              required
            />
          </Field>
          <DialogFooter>
            <Button type="submit" size="lg" disabled={submitting}>
              <PhoneCall className="mr-1.5 size-4" /> {submitting ? 'กำลังบันทึก...' : 'บันทึกประวัติการโทร'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RepairNotes({ job, items, editable }: { job: RepairJob; items: NormalizedJobItem[]; editable: boolean }) {
  const { updateJob } = useAppStore()
  const [saving, setSaving] = React.useState(false)
  const [notesByItem, setNotesByItem] = React.useState<
    Record<string, { diagnosis: string; resolution: string; result: string }>
  >(() => {
    const initial: Record<string, { diagnosis: string; resolution: string; result: string }> = {}
    for (const it of items) {
      initial[it.id] = {
        diagnosis: it.diagnosis ?? '',
        resolution: it.resolution ?? '',
        result: it.result ?? '',
      }
    }
    return initial
  })
  const itemsSignature = `${job.id}:${items.map((i) => i.id).join(',')}`

  React.useEffect(() => {
    const initial: Record<string, { diagnosis: string; resolution: string; result: string }> = {}
    for (const it of items) {
      initial[it.id] = {
        diagnosis: it.diagnosis ?? '',
        resolution: it.resolution ?? '',
        result: it.result ?? '',
      }
    }
    setNotesByItem(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature])

  const updateField = (itemId: string, field: 'diagnosis' | 'resolution' | 'result', value: string) => {
    setNotesByItem((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] ?? { diagnosis: '', resolution: '', result: '' }), [field]: value },
    }))
  }

  const renderMachineHeader = (it: NormalizedJobItem, idx: number) => {
    const bm = formatBrandModel(it)
    const sn = it.serialNo && it.serialNo.trim() !== '-' ? it.serialNo.trim() : ''
    return (
      <div className="mb-3 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-primary">
            {items.length > 1 ? `เครื่องที่ ${idx + 1}/${items.length}` : 'เครื่องซ่อม'} · {bm}
          </span>
          <span className="text-[11px] text-muted-foreground">{it.machineType}</span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {sn ? `S/N: ${sn}` : 'ไม่ระบุ S/N'}
          {it.symptom ? ` · อาการ: ${it.symptom}` : ''}
        </p>
      </div>
    )
  }

  return (
    <Panel title={items.length > 1 ? `ผลการตรวจสอบและการซ่อม (${items.length} เครื่อง)` : 'ผลการตรวจสอบและการซ่อม'}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setSaving(true)
          try {
            const first = notesByItem[items[0]?.id] ?? { diagnosis: '', resolution: '', result: '' }
            const itemResults = items.map((it) => {
              const entry = notesByItem[it.id] ?? {
                diagnosis: it.diagnosis ?? '',
                resolution: it.resolution ?? '',
                result: it.result ?? '',
              }
              return {
                id: it.id,
                diagnosis: entry.diagnosis.trim() || null,
                resolution: entry.resolution.trim() || null,
                result: entry.result.trim() || null,
              }
            })

            const payload: Record<string, unknown> = {
              diagnosis: first.diagnosis.trim() || undefined,
              resolution: first.resolution.trim() || undefined,
              result: first.result.trim() || undefined,
              itemResults,
            }

            const res = await updateJob(job.id, payload as Partial<RepairJob>)
            if (res.ok) toast.success('บันทึกผลการซ่อมแล้ว')
            else toast.error(res.error)
          } finally {
            setSaving(false)
          }
        }}
      >
        {items.map((it, idx) => {
          const entry = notesByItem[it.id] ?? {
            diagnosis: it.diagnosis ?? '',
            resolution: it.resolution ?? '',
            result: it.result ?? '',
          }
          const hasCustomResult = Boolean(entry.result && !REPAIR_RESULT_OPTIONS.includes(entry.result))
          return editable ? (
            <div key={it.id} className="rounded-xl border border-border/80 p-3">
              {renderMachineHeader(it, idx)}
              <div className="grid gap-3">
                <Field label="ผลการตรวจสอบ" htmlFor={`diagnosis-${it.id}`}>
                  <Textarea
                    id={`diagnosis-${it.id}`}
                    value={entry.diagnosis}
                    onChange={(e) => updateField(it.id, 'diagnosis', e.target.value)}
                    rows={2}
                  />
                </Field>
                <Field label="วิธีแก้ไข" htmlFor={`resolution-${it.id}`}>
                  <Textarea
                    id={`resolution-${it.id}`}
                    value={entry.resolution}
                    onChange={(e) => updateField(it.id, 'resolution', e.target.value)}
                    rows={2}
                  />
                </Field>
                <Field label="ผลการซ่อม" htmlFor={`result-${it.id}`}>
                  <select
                    id={`result-${it.id}`}
                    className="native-select"
                    value={entry.result}
                    onChange={(e) => updateField(it.id, 'result', e.target.value)}
                  >
                    <option value="">— เลือกผลการซ่อม —</option>
                    {hasCustomResult && <option value={entry.result}>{entry.result}</option>}
                    {REPAIR_RESULT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          ) : (
            <div key={it.id} className="rounded-xl border border-border/80 p-3">
              {renderMachineHeader(it, idx)}
              <div className="grid gap-2">
                <Item label="ผลการตรวจสอบ" value={it.diagnosis} />
                <Item label="วิธีแก้ไข" value={it.resolution} />
                <Item label="ผลการซ่อม" value={it.result} />
              </div>
            </div>
          )
        })}
        {editable && (
          <Button type="submit" variant="outline" disabled={saving} className="no-print w-fit">
            <Save /> {saving ? 'กำลังบันทึก...' : 'บันทึกผล'}
          </Button>
        )}
      </form>
    </Panel>
  )
}

function AssignPanel({ job }: { job: RepairJob }) {
  const { currentUser, profiles, profileName, assignTechnician } = useAppStore()
  const techs = profiles.filter((p) => p.role === 'TECH' && p.active)
  const isAdmin = currentUser?.role === 'ADMIN'
  const closed = job.status === 'COMPLETED' || job.status === 'CANCELLED'
  return (
    <Panel title="ช่างผู้รับผิดชอบ">
      {isAdmin && !closed ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault()
            const id = String(new FormData(e.currentTarget).get('tech'))
            if (!id) {
              toast.error('กรุณาเลือกช่าง')
              return
            }
            const res = await assignTechnician(job.id, id)
            if (!res.ok) {
              toast.error(res.error)
              return
            }
            toast.success(`มอบหมายให้ ${profileName(id)} แล้ว`)
          }}
        >
          <select name="tech" aria-label="เลือกช่าง" className="native-select" defaultValue={job.technicianId ?? ''}>
            <option value="">— เลือกช่าง —</option>
            {techs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
          <Button type="submit" className="h-11 md:h-10">
            มอบหมาย
          </Button>
        </form>
      ) : (
        <p className="text-sm">{job.technicianId ? profileName(job.technicianId) : 'ยังไม่มอบหมาย'}</p>
      )}
    </Panel>
  )
}

function EditCustomerDialog({ job, open, onOpenChange }: { job: RepairJob; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { updateJob } = useAppStore()
  const [saving, setSaving] = React.useState(false)
  const [addressDetail, setAddressDetail] = React.useState(
    () => (job as RepairJob & { address?: string }).address || '',
  )
  const [appointmentInput, setAppointmentInput] = React.useState('')
  const [returnAppointmentInput, setReturnAppointmentInput] = React.useState('')
  const [returnNoteInput, setReturnNoteInput] = React.useState('')

  React.useEffect(() => {
    if (open) {
      setAddressDetail((job as RepairJob & { address?: string }).address || '')
      setAppointmentInput(toLocalDateTimeInput((job as RepairJob & { appointmentAt?: string | null }).appointmentAt))
      setReturnAppointmentInput(toLocalDateTimeInput(getReturnAppointmentAt(job)))
      setReturnNoteInput(getReturnAppointmentNote(job) ?? '')
      setSaving(false)
    }
  }, [open, job])

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            แก้ไขข้อมูลลูกค้า · <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setSaving(true)
            try {
              const f = new FormData(e.currentTarget)
              const normalizedAppt = appointmentInput.trim()
                ? new Date(appointmentInput.trim()).toISOString()
                : null
              const normalizedReturnAppt = returnAppointmentInput.trim()
                ? new Date(returnAppointmentInput.trim()).toISOString()
                : null
              const normalizedReturnNote = returnNoteInput.trim() || null

              const res = await updateJob(job.id, {
                customerName: String(f.get('customerName')),
                phone: String(f.get('phone')),
                address: addressDetail.trim(),
                appointmentAt: normalizedAppt,
                returnAppointmentAt: normalizedReturnAppt,
                return_appointment_at: normalizedReturnAppt,
                returnAppointmentNote: normalizedReturnNote,
                return_appointment_note: normalizedReturnNote,
              } as Record<string, unknown>)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success('บันทึกการแก้ไขแล้ว')
              onOpenChange(false)
            } finally {
              setSaving(false)
            }
          }}
        >
          <Field label="ชื่อลูกค้า" htmlFor="customerName" required>
            <Input id="customerName" name="customerName" defaultValue={job.customerName} required />
          </Field>
          <Field label="เบอร์โทรศัพท์" htmlFor="phone" required>
            <Input id="phone" name="phone" defaultValue={job.phone} required />
          </Field>
          <Field label="ที่อยู่" htmlFor="edit-addressDetail">
            <Input id="edit-addressDetail" value={addressDetail} onChange={(e) => setAddressDetail(e.target.value)} />
          </Field>
          <Field label="วันนัดเข้าหน้างาน" htmlFor="appointmentAt">
            <div className="flex items-center gap-2">
              <Input
                id="appointmentAt"
                name="appointmentAt"
                type="datetime-local"
                value={appointmentInput}
                onChange={(e) => setAppointmentInput(e.target.value)}
              />
              {appointmentInput && (
                <Button type="button" variant="outline" size="sm" onClick={() => setAppointmentInput('')}>
                  ล้าง
                </Button>
              )}
            </div>
          </Field>
          <Field label="วันนัดส่งเครื่องคืน" htmlFor="returnAppointmentAt">
            <div className="flex items-center gap-2">
              <Input
                id="returnAppointmentAt"
                name="returnAppointmentAt"
                type="datetime-local"
                value={returnAppointmentInput}
                onChange={(e) => setReturnAppointmentInput(e.target.value)}
              />
              {returnAppointmentInput && (
                <Button type="button" variant="outline" size="sm" onClick={() => setReturnAppointmentInput('')}>
                  ล้าง
                </Button>
              )}
            </div>
          </Field>
          <Field label="หมายเหตุส่งคืน / สถานที่ส่งคืน" htmlFor="edit-returnNote">
            <Input
              id="edit-returnNote"
              value={returnNoteInput}
              onChange={(e) => setReturnNoteInput(e.target.value)}
              placeholder="เช่น ส่งที่บ้านลูกค้าช่วงเช้า, ฝากนิติ"
            />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึก'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CompleteJobDialog({
  job,
  open,
  onOpenChange,
  isClosing,
  setIsClosing,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
  isClosing: boolean
  setIsClosing: React.Dispatch<React.SetStateAction<boolean>>
}) {
  const { currentUser, changeStatus, updateJob } = useAppStore()
  const [closeNote, setCloseNote] = React.useState('')
  const isAdmin = currentUser?.role === 'ADMIN'
  const inPendingReturn = isPendingReturn(job.status)

  React.useEffect(() => {
    if (open) {
      setCloseNote('')
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={(v) => !isClosing && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isAdmin || inPendingReturn ? 'ยืนยันปิดงาน' : 'ส่งคำขอปิดงานเพื่อรอตรวจรับ'} ·{' '}
            <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
          <DialogDescription>
            {isAdmin || inPendingReturn
              ? 'อนุมัติปิดใบงานนี้เป็นเสร็จสมบูรณ์ทันที'
              : 'ระบบจะส่งใบงานเข้าแท็บ "ตรวจรับ / อนุมัติปิดงาน" เพื่อให้ผู้มีสิทธิ์อนุมัติ'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (isClosing) return
            setIsClosing(true)
            try {
              const note =
                closeNote.trim() ||
                (isAdmin || inPendingReturn ? 'ปิดงานเรียบร้อย' : 'ช่างส่งขอปิดงานเพื่อรอตรวจรับ')

              if (!isAdmin && !inPendingReturn) {
                const now = new Date().toISOString()
                const upd = await updateJob(job.id, {
                  completionRequestedAt: now,
                  completion_requested_at: now,
                } as Partial<RepairJob>)
                if (!upd.ok) {
                  toast.error(upd.error)
                  return
                }
                const res = await changeStatus(
                  job.id,
                  job.status as DomainJobStatus,
                  `ส่งขออนุมัติปิดงาน: ${note}`,
                )
                if (!res.ok) {
                  toast.error(res.error)
                  return
                }
                toast.success(`ส่งใบงาน ${job.jobNo} เข้าคิวรออนุมัติปิดงานแล้ว`)
                onOpenChange(false)
                return
              }

              const upd = await updateJob(job.id, {
                completionRequestedAt: null,
                completion_requested_at: null,
              } as Partial<RepairJob>)
              if (!upd.ok) {
                toast.error(upd.error)
                return
              }
              const res = await changeStatus(job.id, 'COMPLETED', note)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success(`ปิดใบงาน ${job.jobNo} เรียบร้อยแล้ว`)
              onOpenChange(false)
            } finally {
              setIsClosing(false)
            }
          }}
        >
          <Field label="หมายเหตุการปิดงาน" htmlFor="close-note">
            <Textarea id="close-note" rows={2} value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isClosing} onClick={() => onOpenChange(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={isClosing}>
              {isClosing
                ? 'กำลังบันทึก...'
                : isAdmin || inPendingReturn
                  ? 'ยืนยันปิดงาน'
                  : 'ส่งขออนุมัติปิดงาน'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CancelJobDialog({ job, open, onOpenChange }: { job: RepairJob; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { changeStatus } = useAppStore()
  const [reason, setReason] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setReason('')
      setSubmitting(false)
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            ยกเลิกใบงาน <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const trimmed = reason.trim()
            if (!trimmed) {
              toast.error('กรุณาระบุเหตุผลการยกเลิก')
              return
            }
            setSubmitting(true)
            try {
              const res = await changeStatus(job.id, 'CANCELLED', trimmed)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success('ยกเลิกใบงานแล้ว')
              onOpenChange(false)
            } finally {
              setSubmitting(false)
            }
          }}
        >
          <Field label="เหตุผลการยกเลิก" htmlFor="cancel-reason" required>
            <Textarea id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
              ปิด
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกงาน'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function IssuePartDialog({ job, open, onOpenChange }: { job: RepairJob; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { inventory, moveStock } = useAppStore()
  const [partId, setPartId] = React.useState('')
  const [qty, setQty] = React.useState(1)
  const [submitting, setSubmitting] = React.useState(false)
  const item = inventory.find((i) => i.id === partId)

  React.useEffect(() => {
    if (open) {
      setPartId('')
      setQty(1)
      setSubmitting(false)
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            เบิกอะไหล่สำหรับ <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (submitting || !partId) return
            setSubmitting(true)
            try {
              const res = await moveStock({ partId, type: 'OUT', qty, jobId: job.id })
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              toast.success(`เบิก ${item?.name} × ${qty} แล้ว`)
              setPartId('')
              setQty(1)
              onOpenChange(false)
            } finally {
              setSubmitting(false)
            }
          }}
        >
          <Field label="อะไหล่" htmlFor="issue-part">
            <select
              id="issue-part"
              className="native-select"
              value={partId}
              onChange={(e) => {
                setPartId(e.target.value)
                setQty(1)
              }}
              disabled={submitting}
              required
            >
              <option value="">— เลือกอะไหล่ —</option>
              {inventory.map((i) => (
                <option key={i.id} value={i.id} disabled={(i.onHand ?? i.qty) <= 0}>
                  {i.code} · {i.name} (คงเหลือ {i.onHand ?? i.qty})
                </option>
              ))}
            </select>
          </Field>
          <Field label="จำนวน" htmlFor="issue-qty">
            <Input
              id="issue-qty"
              name="qty"
              type="number"
              min={1}
              max={item?.onHand ?? item?.qty}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value) || 1)}
              disabled={submitting}
              required
            />
          </Field>
          <DialogFooter>
            <Button type="submit" size="lg" disabled={!partId || submitting}>
              {submitting ? 'กำลังเบิก...' : 'ยืนยันการเบิก'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
