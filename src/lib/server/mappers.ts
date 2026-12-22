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
  RefreshCw,
  RotateCcw,
  Save,
  ScanBarcode,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  Wrench,
  X,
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
  STATUS_LABEL,
  URGENCY_LABEL,
  allowedNextStatuses,
  fmtDateTime,
  isOverdue,
  type JobStatus,
  type RepairJob,
  type Urgency,
} from '@/lib/domain'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { analyzeSymptoms } from '@/utils/symptomAnalyzer'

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

const UNKNOWN_VALUE = '__UNKNOWN__'
const WARRANTY_DAYS = 30

interface ThaiAddressEntry {
  district: string
  amphoe: string
  province: string
  zipcode: number | string
}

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

function cleanSerialCode(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      const paramSn =
        url.searchParams.get('sn') ||
        url.searchParams.get('serial') ||
        url.searchParams.get('serialNo') ||
        url.searchParams.get('s')
      if (paramSn) return paramSn.trim().toUpperCase()
      const lastSeg = url.pathname.split('/').filter(Boolean).pop()
      if (lastSeg && lastSeg.length >= 5) return lastSeg.trim().toUpperCase()
    } catch {
      // fallback to regex
    }
  }

  return trimmed
    .replace(/^(s\/n|sn|serial\s*no\.?|serial)\s*[:#-]?\s*/i, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .toUpperCase()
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
      diagnosis: item.diagnosis ? String(item.diagnosis) : undefined,
      resolution: item.resolution ? String(item.resolution) : undefined,
      result: item.result ? String(item.result) : undefined,
    }))
  }
  return [
    {
      id: `${job.id}-item-0`,
      machineType: job.applianceType || job.machineType || '—',
      brand: job.brand || '',
      model: job.model || '',
      serialNo: job.serialNo,
      symptom: job.symptom || '—',
      details: job.details,
      diagnosis: job.diagnosis,
      resolution: job.resolution,
      result: job.result,
    },
  ]
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fallback below
    }
  }
  if (typeof document === 'undefined') return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  textarea.setSelectionRange(0, text.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  } finally {
    textarea.remove()
  }
  return ok
}

function buildJobSummaryText(params: {
  job: RepairJob
  items: NormalizedJobItem[]
  elapsedLabel: string
  jobUrl: string
  warrantyMatches: WarrantyMatch[]
}): string {
  const { job, items, elapsedLabel, jobUrl, warrantyMatches } = params
  const apptText = job.appointmentAt ? fmtDateTime(job.appointmentAt) : 'ยังไม่ระบุนัด'

  const machineBlocks = items.flatMap((it, idx) => {
    const bm = formatBrandModel(it)
    const snText = it.serialNo && it.serialNo.trim() !== '-' ? ` · S/N ${it.serialNo.trim()}` : ''
    const title = items.length > 1 ? `เครื่องที่ ${idx + 1}/${items.length}` : 'เครื่องซ่อม'
    const lines = [
      `🧺 ${title}: ${it.machineType} · ${bm}${snText}`,
      `   อาการ: ${it.symptom || '—'}`,
    ]
    if (it.diagnosis?.trim()) lines.push(`   ตรวจพบ: ${it.diagnosis.trim()}`)
    if (it.resolution?.trim()) lines.push(`   วิธีแก้: ${it.resolution.trim()}`)
    if (it.result?.trim()) lines.push(`   ผลซ่อม: ${it.result.trim()}`)
    return lines
  })

  const partsSummary =
    job.parts.length > 0
      ? `💰 อะไหล่ที่เบิก: ${job.parts.length} รายการ (รวม ${job.parts.reduce((s, p) => s + (p.qty || 0), 0)} ชิ้น)`
      : '💰 อะไหล่ที่เบิก: ยังไม่มี'

  const warrantyLine =
    warrantyMatches.length > 0
      ? `📌 ประกัน 30 วัน: เคยปิดงาน ${warrantyMatches[0].job.jobNo} (${warrantyMatches[0].daysAgo} วันที่แล้ว)`
      : null

  return [
    `📋 สรุปงานซ่อม · ${job.jobNo}`,
    `📌 สถานะ: ${STATUS_LABEL[job.status]} · ${URGENCY_LABEL[job.urgency]} (${elapsedLabel})`,
    ...(warrantyLine ? [warrantyLine] : []),
    `👤 ลูกค้า: ${job.customerName} · โทร ${job.phone}`,
    `   นัดหมาย: ${apptText}`,
    ...machineBlocks,
    partsSummary,
    `🔗 ${jobUrl}`,
  ].join('\n')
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
          (h.to === 'IN_PROGRESS' || h.to === 'WAITING_PARTS' || h.to === 'COMPLETED'),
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
    curItems
      .map((i) => (i.serialNo || '').trim().toLowerCase())
      .filter((s) => s && s !== '-'),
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

function getElapsedRepairInfo(job: RepairJob): { days: number; label: string; tone: 'normal' | 'warn' | 'danger' | 'done' } {
  const startMs = new Date(job.receivedAt).getTime()
  if (Number.isNaN(startMs)) return { days: 0, label: 'แจ้งวันนี้', tone: 'normal' }

  const isClosed = job.status === 'COMPLETED' || job.status === 'CANCELLED'
  let endMs = Date.now()
  if (isClosed) {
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

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function parseThaiAddress(rawAddress?: string) {
  let rawAddr = rawAddress || ''
  let zipcode = ''
  let province = UNKNOWN_VALUE
  let amphoe = UNKNOWN_VALUE
  let district = UNKNOWN_VALUE

  const zipMatch = rawAddr.match(/\b(\d{5})\b/)
  if (zipMatch) {
    zipcode = zipMatch[1]
    rawAddr = rawAddr.replace(zipMatch[0], '').trim()
  }

  const provMatch = rawAddr.match(/(?:จ\.|จังหวัด)\s*([^\s]+)/)
  if (provMatch) {
    province = provMatch[1]
    rawAddr = rawAddr.replace(provMatch[0], '').trim()
  } else if (rawAddr.includes('กรุงเทพมหานคร')) {
    province = 'กรุงเทพมหานคร'
    rawAddr = rawAddr.replace('กรุงเทพมหานคร', '').trim()
  }

  const ampMatch = rawAddr.match(/(?:อ\.|อำเภอ|เขต)\s*([^\s]+)/)
  if (ampMatch) {
    amphoe = ampMatch[1]
    rawAddr = rawAddr.replace(ampMatch[0], '').trim()
  }

  const distMatch = rawAddr.match(/(?:ต\.|ตำบล|แขวง)\s*([^\s]+)/)
  if (distMatch) {
    district = distMatch[1]
    rawAddr = rawAddr.replace(distMatch[0], '').trim()
  }

  return {
    addressDetail: rawAddr.trim(),
    province,
    amphoe,
    district,
    zipcode,
  }
}

function fmtMoney(n: number): string {
  return n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function applyPrintLayout(el: HTMLElement, compact: number, fs: number) {
  const c = Math.max(0, Math.min(1, compact))
  const lerp = (start: number, end: number) => +(start + (end - start) * c).toFixed(2)
  const fsRatio = Math.max(0, Math.min(1, (12 - fs) / (12 - 9)))
  const logoH = +(lerp(54, 36) - fsRatio * 6).toFixed(2)

  el.style.setProperty('--p-fs', `${fs.toFixed(2)}px`)
  el.style.setProperty('--p-gap', `${lerp(8, 3)}px`)
  el.style.setProperty('--p-pad', `${lerp(9, 3.5)}px`)
  el.style.setProperty('--p-cell-y', `${lerp(6, 2)}px`)
  el.style.setProperty('--p-line-pt', `${lerp(16, 8)}px`)
  el.style.setProperty('--p-sig-gap', `${lerp(28, 14)}px`)
  el.style.setProperty('--p-logo-h', `${Math.max(28, logoH)}px`)
  el.style.setProperty('--p-lh', `${lerp(1.32, 1.18)}`)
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
  el.classList.add('print-measuring')
  try {
    const measureHeight = () => Math.max(el.scrollHeight, Math.ceil(el.getBoundingClientRect().height))

    let compact = 0
    let fs = 12
    applyPrintLayout(el, compact, fs)

    while (measureHeight() > maxHeight && compact < 1) {
      compact = Math.min(1, +(compact + 0.05).toFixed(2))
      applyPrintLayout(el, compact, fs)
    }

    while (measureHeight() > maxHeight && fs > 9) {
      fs = Math.max(9, +(fs - 0.25).toFixed(2))
      applyPrintLayout(el, 1, fs)
    }

    const finalHeight = measureHeight()
    if (finalHeight > maxHeight) {
      const ratio = Math.max(0.55, Math.min(1, maxHeight / finalHeight))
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
  const [cancelDialogOpen, setCancelDialogOpen] = React.useState(false)
  const [completeDialogOpen, setCompleteDialogOpen] = React.useState(false)
  const [isClosing, setIsClosing] = React.useState(false)
  const [changingStatusTo, setChangingStatusTo] = React.useState<JobStatus | null>(null)
  const [revertingStatus, setRevertingStatus] = React.useState(false)
  const [changingUrgency, setChangingUrgency] = React.useState(false)
  const [partOpen, setPartOpen] = React.useState(false)
  const [editCustomerOpen, setEditCustomerOpen] = React.useState(false)
  const [callLogOpen, setCallLogOpen] = React.useState(false)
  const [quoteOpen, setQuoteOpen] = React.useState(false)
  const [copiedLine, setCopiedLine] = React.useState(false)
  const [copiedSummary, setCopiedSummary] = React.useState(false)
  const [returningPartIdx, setReturningPartIdx] = React.useState<number | null>(null)
  const [printMode, setPrintMode] = React.useState<'FIELD' | 'QUOTE'>('FIELD')

  const [openMenu, setOpenMenu] = React.useState<'STATUS' | 'ACTION' | 'PRINT' | 'URGENCY' | null>(null)
  const menuContainerRef = React.useRef<HTMLDivElement>(null)
  const repairNotesRef = React.useRef<HTMLDivElement>(null)
  const printSheetRef = React.useRef<HTMLDivElement | null>(null)
  const [printRequest, setPrintRequest] = React.useState<{ mode: 'FIELD' | 'QUOTE'; seq: number } | null>(null)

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
    window.addEventListener('beforeprint', onBeforePrint)
    return () => window.removeEventListener('beforeprint', onBeforePrint)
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
    run()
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

  const next = allowedNextStatuses(job.status, role)
  const canWork = role === 'ADMIN' || (role === 'TECH' && job.technicianId === currentUser!.id)
  const canEditCustomer = role === 'ADMIN' || role === 'FRONT'
  const closed = job.status === 'COMPLETED' || job.status === 'CANCELLED'
  const brandLabel = job.brand?.trim() || 'ผู้ผลิต'
  const jobItems = React.useMemo(() => getJobItems(job), [job])
  const symptomAnalyses = React.useMemo(
    () => analyzeSymptoms(jobItems.flatMap((it) => [it.symptom, it.details])),
    [jobItems],
  )
  const elapsedInfo = getElapsedRepairInfo(job)
  const warrantyMatches = React.useMemo(() => findWarrantyMatches(job, jobs), [job, jobs])
  const repairApprovedAt = React.useMemo(() => getRepairApprovedAt(job), [job])
  const isUnscheduledAssign =
    (job.status === 'WAITING_ASSIGN' || job.status === 'ASSIGNED') && !job.appointmentAt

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

  const canRevertStatus = Boolean(previousStatus) && (canWork || role === 'FRONT')

  const primaryNextStatus = React.useMemo<JobStatus | null>(() => {
    if (next.length === 0) return null
    if (job.status === 'WAITING_APPROVAL' && next.includes('IN_PROGRESS')) return 'IN_PROGRESS'
    const nonCancel = next.filter((s) => s !== 'CANCELLED')
    return nonCancel[0] ?? next[0]
  }, [next, job.status])

  const secondaryNextStatuses = React.useMemo<JobStatus[]>(() => {
    if (!primaryNextStatus) return []
    return next.filter((s) => s !== primaryNextStatus)
  }, [next, primaryNextStatus])

  const normalSecondaryStatuses = React.useMemo(
    () => secondaryNextStatuses.filter((s) => s !== 'CANCELLED'),
    [secondaryNextStatuses],
  )
  const riskySecondaryStatuses = React.useMemo(
    () => secondaryNextStatuses.filter((s) => s === 'CANCELLED'),
    [secondaryNextStatuses],
  )

  const primaryButtonLabel = React.useMemo(() => {
    if (!primaryNextStatus) return ''
    if (job.status === 'WAITING_APPROVAL' && primaryNextStatus === 'IN_PROGRESS') {
      return 'ลูกค้าอนุมัติ → เริ่มซ่อม'
    }
    return STATUS_LABEL[primaryNextStatus]
  }, [job.status, primaryNextStatus])

  const hasAnyItemNotes = jobItems.some((it) =>
    Boolean(it.diagnosis?.trim() || it.resolution?.trim() || it.result?.trim()),
  )
  const missingRepairNotes =
    !job.diagnosis?.trim() && !job.resolution?.trim() && !job.result?.trim() && !hasAnyItemNotes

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

  const handleRevertStatus = async () => {
    setOpenMenu(null)
    if (!previousStatus || changingStatusTo || isClosing || revertingStatus) return
    setRevertingStatus(true)
    try {
      const res = await changeStatus(
        job.id,
        previousStatus,
        `↩️ ย้อนสถานะกลับจาก “${STATUS_LABEL[job.status]}” เป็น “${STATUS_LABEL[previousStatus]}”`,
      )
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`ย้อนสถานะกลับเป็น “${STATUS_LABEL[previousStatus]}” แล้ว`)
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

    if (targetStatus === 'COMPLETED') {
      if (missingRepairNotes) {
        toast.error('กรุณากรอกผลการตรวจสอบ วิธีแก้ไข หรือผลการซ่อม และกด "บันทึกผล" ก่อนปิดงาน')
        repairNotesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return
      }
      setCompleteDialogOpen(true)
      return
    }

    setChangingStatusTo(targetStatus)
    try {
      const approvesRepair =
        job.status === 'WAITING_APPROVAL' &&
        (targetStatus === 'IN_PROGRESS' || targetStatus === 'WAITING_PARTS')

      if (approvesRepair) {
        await updateJob(job.id, {
          repairApprovedAt: new Date().toISOString(),
        } as Record<string, unknown>)
      }

      const res = await changeStatus(job.id, targetStatus)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(
        approvesRepair
          ? `บันทึกว่าลูกค้าอนุมัติซ่อมแล้ว และเปลี่ยนสถานะเป็น “${STATUS_LABEL[targetStatus]}”`
          : `เปลี่ยนสถานะเป็น “${STATUS_LABEL[targetStatus]}” แล้ว`,
      )
    } finally {
      setChangingStatusTo(null)
    }
  }

  const buildJobPartQuoteLines = React.useCallback((): QuoteLineItem[] => {
    return job.parts
      .filter((p) => p.qty > 0)
      .map((p, idx) => {
        const inv = inventory.find((x) => x.id === p.partId)
        const basePrice = Number(
          (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.price ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.sellPrice ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.cost ??
            0,
        )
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
      setQuoteLines((prev) => {
        const manualLines = prev.filter((l) => l.source !== 'JOB_PART')
        return [...latestPartLines, ...manualLines]
      })
    }
    setQuoteOpen(true)
  }

  const handleSyncJobPartsToQuote = () => {
    const latestPartLines = buildJobPartQuoteLines()
    setQuoteLines((prev) => {
      const manualLines = prev.filter((l) => l.source !== 'JOB_PART')
      return [...latestPartLines, ...manualLines]
    })
    toast.success(`อัปเดตรายการอะไหล่จากใบงานแล้ว (${latestPartLines.length} รายการ)`)
  }

  const handleAddStockToQuote = () => {
    if (!quoteStockPartId) {
      toast.error('กรุณาเลือกอะไหล่จากสต๊อกก่อน')
      return
    }
    const inv = inventory.find((x) => x.id === quoteStockPartId)
    if (!inv) return
    const unitPrice = Number(
      (inv as { price?: number; sellPrice?: number; cost?: number }).price ??
        (inv as { price?: number; sellPrice?: number; cost?: number }).sellPrice ??
        (inv as { price?: number; sellPrice?: number; cost?: number }).cost ??
        0,
    )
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

  const quoteSubtotal = quoteLines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0)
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
            by: job.receivedBy,
            note: 'รับแจ้งงานซ่อมเข้าระบบ',
          },
        ]

  const handlePrintField = () => {
    setOpenMenu(null)
    setPrintMode('FIELD')
    setPrintRequest({ mode: 'FIELD', seq: Date.now() })
  }

  const handlePrintQuote = () => {
    setPrintMode('QUOTE')
    setQuoteOpen(false)
    setPrintRequest({ mode: 'QUOTE', seq: Date.now() })
  }

  const handleCopyJobSummary = async () => {
    setOpenMenu(null)
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://soundstar-service-01.netlify.app'
    const summary = buildJobSummaryText({
      job,
      items: jobItems,
      elapsedLabel: elapsedInfo.label,
      jobUrl: `${origin}/jobs/${job.id}`,
      warrantyMatches,
    })
    const ok = await copyTextWithFallback(summary)
    if (!ok) {
      toast.error('ไม่สามารถคัดลอกสรุปงานได้ กรุณาลองใหม่อีกครั้ง')
      return
    }
    setCopiedSummary(true)
    toast.success('คัดลอกสรุปงานแล้ว')
    window.setTimeout(() => setCopiedSummary(false), 2000)
  }

  const handleCopyTechLine = async () => {
    setOpenMenu(null)
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://soundstar-service-01.netlify.app'
    const jobUrl = `${origin}/jobs/${job.id}`
    const apptText = job.appointmentAt ? fmtDateTime(job.appointmentAt) : 'ยังไม่ระบุนัด'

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

    const message = [
      `🚨🚨 แจ้งงานซ่อม · Hatyai Soundstar${jobItems.length > 1 ? ` (${jobItems.length} เครื่อง)` : ''} 🚨🚨`,
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      `เลขที่ใบงาน: ${job.jobNo} (${STATUS_LABEL[job.status]} · ${elapsedInfo.label})`,
      ...warrantyAlertLine,
      `ความเร่งด่วน: ${URGENCY_LABEL[job.urgency]} | นัดหมาย: ${apptText}`,
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      `👤 ลูกค้า: ${job.customerName}${job.contactName ? ` (ติดต่อ: ${job.contactName})` : ''}`,
      `📞 โทร: ${job.phone}`,
      `📍 ที่อยู่: ${job.address}`,
      `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`,
      ...itemsLines,
      ...(job.note ? [`┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`, `📝 หมายเหตุ: ${job.note}`] : []),
      ``,
      `🔗 ดูรายละเอียด/อัปเดตงาน: ${jobUrl}`,
    ].join('\n')

    const ok = await copyTextWithFallback(message)
    if (!ok) {
      toast.error('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาลองใหม่อีกครั้ง')
      return
    }
    setCopiedLine(true)
    toast.success('คัดลอกข้อความแจ้งช่างแล้ว นำไปวางใน LINE ได้ทันที')
    window.setTimeout(() => setCopiedLine(false), 3000)
  }

  const handleReturnPart = async (partId: string, qty: number, partName: string, idx: number) => {
    const confirmed = window.confirm(`ยืนยันคืนอะไหล่ "${partName}" จำนวน ${qty} ชิ้น กลับเข้าสต๊อกสำหรับใบงาน ${job.jobNo}?`)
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
      if (!res.ok) return toast.error(res.error)
      toast.success(`คืน ${partName} × ${qty} เข้าสต๊อกแล้ว (คงเหลือ ${res.value.balanceAfter})`)
    } finally {
      setReturningPartIdx(null)
    }
  }

  return (
    <div className="mx-auto max-w-4xl print:m-0 print:max-w-none print:w-full print:p-0">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap');

        .print-sheet {
          --p-fs: 12px;
          --p-gap: 8px;
          --p-pad: 9px;
          --p-cell-y: 6px;
          --p-line-pt: 16px;
          --p-sig-gap: 28px;
          --p-logo-h: 54px;
          --p-lh: 1.32;
          font-family: 'Sarabun', 'TH Sarabun New', sans-serif !important;
          font-size: var(--p-fs) !important;
          line-height: var(--p-lh) !important;
          color: #000000 !important;
          background: #ffffff !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }
        .print-sheet *, .print-sheet *::before, .print-sheet *::after {
          box-sizing: border-box;
        }
        .print-sheet.print-measuring {
          display: block !important;
          position: fixed !important;
          left: -10000px !important;
          top: 0 !important;
          width: 190mm !important;
          max-width: 190mm !important;
          visibility: hidden !important;
          pointer-events: none !important;
          background: #ffffff !important;
          color: #000000 !important;
          z-index: -1 !important;
        }
        .ps-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 1em;
          border-bottom: 2px solid #000;
          padding-bottom: calc(var(--p-pad) * 0.75);
        }
        .ps-logo {
          height: var(--p-logo-h);
          width: auto;
          object-fit: contain;
        }
        .ps-company-name { font-size: 1.58em; font-weight: 700; line-height: 1.18; margin: 0; }
        .ps-company-en { font-size: 0.92em; font-weight: 600; color: #374151; margin: 0; }
        .ps-small { font-size: 0.92em; line-height: 1.25; margin: 0; }
        .ps-xs { font-size: 0.83em; margin: 0; }
        .ps-doc-badge {
          display: inline-block;
          border: 2px solid #000;
          padding: calc(var(--p-pad) * 0.45) 0.9em;
          text-align: center;
        }
        .ps-doc-badge-gray { background: #f3f4f6; }
        .ps-doc-title { font-size: 1.33em; font-weight: 700; line-height: 1.2; margin: 0; }
        .ps-jobno { font-size: 1.25em; font-weight: 700; margin: calc(var(--p-gap) * 0.65) 0 0; }
        .ps-qtno { font-size: 1.17em; font-weight: 700; margin: calc(var(--p-gap) * 0.65) 0 0; }
        .ps-meta {
          margin-top: var(--p-gap);
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 0.5em;
          border: 1px solid #000;
          background: #f3f4f6;
          padding: calc(var(--p-pad) * 0.65) 0.7em;
          font-size: 1em;
        }
        .ps-warranty-alert {
          margin-top: var(--p-gap);
          border: 2px solid #000;
          background: #f3f4f6;
          padding: calc(var(--p-pad) * 0.5) 0.7em;
          font-size: 0.96em;
        }
        .ps-box {
          margin-top: var(--p-gap);
          border: 1px solid #000;
          padding: var(--p-pad);
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .ps-box-title {
          border-bottom: 1px solid #000;
          padding-bottom: calc(var(--p-pad) * 0.4);
          font-size: 1.08em;
          font-weight: 700;
          margin: 0;
        }
        .ps-box-head-flex {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.5em;
          border-bottom: 1px solid #000;
          padding-bottom: calc(var(--p-pad) * 0.4);
        }
        .ps-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: calc(var(--p-gap) * 0.45) 1em; }
        .ps-highlight-val { font-size: 1.17em; font-weight: 700; }
        .ps-items-wrap { margin-top: calc(var(--p-gap) * 0.7); }
        .ps-item-sep {
          margin-top: calc(var(--p-gap) * 0.65);
          padding-top: calc(var(--p-gap) * 0.65);
          border-top: 1px dashed #9ca3af;
        }
        .ps-note-sep {
          margin-top: calc(var(--p-gap) * 0.6);
          padding-top: calc(var(--p-gap) * 0.5);
          border-top: 1px solid #d1d5db;
          font-size: 0.92em;
        }
        .ps-dotted {
          margin-top: calc(var(--p-gap) * 0.3);
          border-bottom: 1px dotted #000;
          padding-top: var(--p-line-pt);
        }
        .ps-gap-top { margin-top: var(--p-gap); }
        .ps-table {
          width: 100%;
          border-collapse: collapse;
          border: 1px solid #000;
          font-size: 0.92em;
        }
        .ps-table-quote { font-size: 1em; }
        .ps-table th, .ps-table td {
          border: 1px solid #000;
          padding: var(--p-cell-y) 0.5em;
          vertical-align: top;
          overflow-wrap: anywhere;
        }
        .ps-table thead tr { background: #f3f4f6; }
        .ps-table tr { break-inside: avoid; page-break-inside: avoid; }
        .ps-blank-row td {
          padding-top: calc(var(--p-cell-y) * 1.15);
          padding-bottom: calc(var(--p-cell-y) * 1.15);
        }
        .ps-total-row { background: #f9fafb; font-weight: 700; }
        .ps-total-quote { background: #f3f4f6; font-size: 1.08em; font-weight: 700; }
        .ps-summary {
          margin-top: var(--p-gap);
          border-top: 1px solid #000;
          padding-top: calc(var(--p-pad) * 0.65);
          font-size: 0.96em;
        }
        .ps-terms {
          margin-top: var(--p-gap);
          border: 1px solid #000;
          background: #f9fafb;
          padding: calc(var(--p-pad) * 0.65) 0.75em;
          font-size: 0.92em;
          line-height: 1.28;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .ps-sig-grid-3 {
          margin-top: var(--p-gap);
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 1em;
          border: 1px solid #000;
          padding: var(--p-pad);
          text-align: center;
          font-size: 0.96em;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .ps-sig-grid-2 {
          margin-top: var(--p-gap);
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 1.5em;
          border: 1px solid #000;
          padding: var(--p-pad);
          text-align: center;
          font-size: 1em;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .ps-sig-line {
          margin: var(--p-sig-gap) auto 0;
          width: 80%;
          border-bottom: 1px solid #000;
        }
        .ps-sig-line-quote {
          margin: calc(var(--p-sig-gap) * 1.2) auto 0;
          width: 75%;
          border-bottom: 1px solid #000;
        }
        .ps-sig-name {
          margin: calc(var(--p-gap) * 0.4) 0 0;
          white-space: nowrap;
          overflow: visible;
        }
        .ps-sig-date {
          margin: calc(var(--p-gap) * 0.2) 0 0;
          font-size: 0.88em;
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 7mm 8mm !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            background: white !important;
            color: black !important;
            font-family: 'Sarabun', 'TH Sarabun New', sans-serif !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          aside, nav, header, button, select, iframe, [class*="netlify"], [role="dialog"], [data-radix-portal], [data-sonner-toaster], .no-print {
            display: none !important;
          }
          main, [class*="sidebar"] {
            padding: 0 !important;
            margin: 0 !important;
            min-height: 0 !important;
            background: white !important;
          }
          .print-sheet {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      {/* ==================== ฟอร์มพิมพ์ 1: ใบช่างออกหน้างาน (FIELD) ==================== */}
      {printMode === 'FIELD' && (
        <div ref={printSheetRef} className="print-sheet hidden print:block">
          <div className="ps-header">
            <div className="flex items-start gap-3">
              <img
                src="/logo.png"
                alt="โลโก้บริษัท หาดใหญ่ซาวด์สตาร์ จำกัด"
                className="ps-logo"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
              <div>
                <h1 className="ps-company-name">{company.nameTh}</h1>
                <p className="ps-company-en">{company.nameEn}</p>
                <p className="ps-small">{company.address}</p>
                <p className="ps-small font-semibold">โทร. {company.phones}</p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="ps-doc-badge">
                <p className="ps-doc-title">ใบปฏิบัติงานซ่อมหน้างาน</p>
                <p className="ps-xs uppercase tracking-wider">FIELD SERVICE JOB SHEET</p>
              </div>
              <p className="ps-jobno">
                เลขที่ใบงาน: <span className="underline">{job.jobNo}</span>
              </p>
              <p className="ps-small">
                ความเร่งด่วน: <span className="font-bold">{URGENCY_LABEL[job.urgency]}</span>
              </p>
            </div>
          </div>

          <div className="ps-meta">
            <div>
              <span className="font-semibold">วันที่รับแจ้ง:</span> {fmtDateTime(job.receivedAt)} ({elapsedInfo.label})
            </div>
            <div>
              <span className="font-semibold">วันที่นัดหมาย:</span>{' '}
              <span className="font-bold">{job.appointmentAt ? fmtDateTime(job.appointmentAt) : 'ตามสะดวก / นัดเพิ่ม'}</span>
            </div>
            <div>
              <span className="font-semibold">ช่างผู้รับผิดชอบ:</span>{' '}
              <span className="font-bold">{job.technicianId ? profileName(job.technicianId) : '........................'}</span>
            </div>
          </div>

          {warrantyMatches.length > 0 && (
            <div className="ps-warranty-alert">
              <span className="font-bold">⚠️ แจ้งเตือนงานในประกันอะไหล่ 30 วัน:</span> ลูกค้ารายนี้เคยซ่อมเสร็จในใบงาน{' '}
              <span className="font-bold underline">{warrantyMatches[0].job.jobNo}</span> เมื่อ{' '}
              {fmtDateTime(warrantyMatches[0].completedAt)} (เหลือประกันอีก {warrantyMatches[0].remainingDays} วัน)
            </div>
          )}

          <div className="ps-box">
            <h2 className="ps-box-title">1. ข้อมูลลูกค้าและสถานที่ปฏิบัติงาน</h2>
            <div className="ps-grid-2 ps-items-wrap">
              <p>
                <span className="font-semibold">ชื่อลูกค้า:</span>{' '}
                <span className="ps-highlight-val">{job.customerName}</span>
              </p>
              <p>
                <span className="font-semibold">เบอร์โทรศัพท์:</span>{' '}
                <span className="ps-highlight-val">{job.phone}</span>
                {job.contactName ? <span className="ml-2">(ติดต่อ: {job.contactName})</span> : null}
              </p>
              <p className="col-span-2" style={{ overflowWrap: 'anywhere' }}>
                <span className="font-semibold">ที่อยู่ / สถานที่ติดตั้ง:</span> {job.address}
              </p>
            </div>
          </div>

          <div className="ps-box">
            <h2 className="ps-box-title">
              2. ข้อมูลเครื่องซ่อมและอาการเสีย ({jobItems.length} เครื่อง)
            </h2>
            <div className="ps-items-wrap">
              {jobItems.map((it, idx) => (
                <div key={it.id} className={cn(idx > 0 && 'ps-item-sep')}>
                  <p>
                    {jobItems.length > 1 && <span className="font-bold">เครื่องที่ {idx + 1}: </span>}
                    <span className="font-semibold">ประเภท:</span> <span className="font-bold">{it.machineType}</span> ·{' '}
                    <span className="font-semibold">ยี่ห้อ/รุ่น:</span> <span className="font-bold">{formatBrandModel(it)}</span>
                    {it.serialNo && it.serialNo !== '-' ? <span className="ml-2">· S/N: {it.serialNo}</span> : null}
                  </p>
                  <p style={{ overflowWrap: 'anywhere' }}>
                    <span className="font-semibold">อาการเสียที่แจ้ง:</span>{' '}
                    <span className="font-bold underline">{it.symptom}</span>
                    {it.details ? <span className="ps-small ml-2">({it.details})</span> : null}
                  </p>
                </div>
              ))}
              {job.note && (
                <p className="ps-note-sep" style={{ overflowWrap: 'anywhere' }}>
                  <span className="font-semibold">หมายเหตุใบงาน:</span> {job.note}
                </p>
              )}
            </div>
          </div>

          <div className="ps-box">
            <div className="ps-box-head-flex">
              <h2 className="ps-box-title" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                3. บันทึกการตรวจเช็กและการปฏิบัติงานของช่าง (สำหรับช่างกรอกหน้างาน)
              </h2>
              <div className="ps-small shrink-0 font-semibold">
                เวลาเข้า: _____:_____ น. &nbsp;|&nbsp; เวลาเสร็จ: _____:_____ น.
              </div>
            </div>

            <div className="ps-gap-top">
              <div>
                <p className="font-semibold">สาเหตุ / อาการเสียที่ตรวจพบจริง:</p>
                <div className="ps-dotted" />
                <div className="ps-dotted" />
              </div>
              <div className="ps-gap-top">
                <p className="font-semibold">รายละเอียดการซ่อม / การแก้ไข:</p>
                <div className="ps-dotted" />
                <div className="ps-dotted" />
              </div>
            </div>

            <div className="ps-gap-top">
              <p className="font-bold" style={{ marginBottom: '0.3em' }}>รายการอะไหล่ที่เปลี่ยน / ค่าบริการหน้างาน:</p>
              <table className="ps-table">
                <thead>
                  <tr>
                    <th className="text-center" style={{ width: '7%' }}>ลำดับ</th>
                    <th className="text-left">รายการอะไหล่ / รายละเอียดค่าบริการ</th>
                    <th className="text-center" style={{ width: '11%' }}>จำนวน</th>
                    <th className="text-right" style={{ width: '15%' }}>ราคา/หน่วย</th>
                    <th className="text-right" style={{ width: '15%' }}>จำนวนเงิน</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5].map((row) => (
                    <tr key={row} className="ps-blank-row">
                      <td className="text-center">{row}</td>
                      <td />
                      <td className="text-center" />
                      <td className="text-right" />
                      <td className="text-right" />
                    </tr>
                  ))}
                  <tr className="ps-total-row">
                    <td colSpan={4} className="text-right">
                      รวมค่าใช้จ่ายทั้งสิ้น (บาท)
                    </td>
                    <td className="text-right" />
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="ps-summary">
              <p className="font-bold" style={{ marginBottom: '0.3em' }}>สรุปผลการปฏิบัติงาน:</p>
              <div className="ps-grid-2">
                <div>☐ ซ่อมสำเร็จ / ทดสอบเครื่องใช้งานได้ปกติ</div>
                <div>☐ รออะไหล่ / นัดเข้าดำเนินการซ่อมซ้ำ</div>
                <div>☐ ยกเครื่องกลับซ่อมที่ศูนย์บริการ</div>
                <div>☐ ลูกค้าไม่ประสงค์ซ่อม / ยกเลิกซ่อม</div>
              </div>
            </div>
          </div>

          <div className="ps-terms">
            <p>
              <span className="font-bold">เงื่อนไขการรับประกัน:</span> อะไหล่แท้จาก{' '}
              <span className="font-bold underline">ศูนย์ {brandLabel}</span> รับประกัน 1 เดือน นับจากวันที่ส่งมอบงานซ่อม
              (เฉพาะอะไหล่รายการเดิมและอาการเสียเดิมเท่านั้น ไม่ครอบคลุมความเสียหายจากภัยธรรมชาติ ไฟตก/ไฟเกิน หรือการใช้งานผิดประเภท)
            </p>
          </div>

          <div className="ps-sig-grid-3">
            <div>
              <p className="font-semibold">ผู้รับบริการ / ลูกค้า</p>
              <div className="ps-sig-line" />
              <p className="ps-sig-name">( ............................ )</p>
              <p className="ps-sig-date">วันที่ ...... / ...... / ..........</p>
            </div>
            <div>
              <p className="font-semibold">ช่างผู้เข้าปฏิบัติงาน</p>
              <div className="ps-sig-line" />
              <p className="ps-sig-name">
                ( {job.technicianId ? profileName(job.technicianId) : '............................'} )
              </p>
              <p className="ps-sig-date">วันที่ ...... / ...... / ..........</p>
            </div>
            <div>
              <p className="font-semibold">ผู้รับแจ้งงาน / เจ้าหน้าที่</p>
              <div className="ps-sig-line" />
              <p className="ps-sig-name">( {profileName(job.receivedBy)} )</p>
              <p className="ps-sig-date">วันที่ ...... / ...... / ..........</p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ฟอร์มพิมพ์ 2: ใบเสนอราคาประเมินค่าซ่อม (QUOTE) ==================== */}
      {printMode === 'QUOTE' && (
        <div ref={printSheetRef} className="print-sheet hidden print:block">
          <div className="ps-header">
            <div className="flex items-start gap-3">
              <img
                src="/logo.png"
                alt="โลโก้บริษัท หาดใหญ่ซาวด์สตาร์ จำกัด"
                className="ps-logo"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
              <div>
                <h1 className="ps-company-name">{company.nameTh}</h1>
                <p className="ps-company-en">{company.nameEn}</p>
                <p className="ps-small">{company.address}</p>
                <p className="ps-small font-semibold">
                  โทร. {company.phones}
                  {company.taxId ? ` · เลขประจำตัวผู้เสียภาษี ${company.taxId}` : ''}
                </p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="ps-doc-badge ps-doc-badge-gray">
                <p className="ps-doc-title">ใบเสนอราคา / ประเมินค่าซ่อม</p>
                <p className="ps-xs uppercase tracking-wider">REPAIR QUOTATION</p>
              </div>
              <p className="ps-qtno">
                เลขที่อ้างอิง: <span className="underline">QT-{job.jobNo}</span>
              </p>
              <p className="ps-small">
                วันที่เสนอราคา: {new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
              <p className="ps-small">ยืนราคาภายใน: {quoteValidDays} วัน</p>
            </div>
          </div>

          <div className="ps-box ps-grid-2">
            <div>
              <p className="ps-box-title" style={{ fontSize: '1em', marginBottom: '0.3em' }}>ข้อมูลลูกค้า / ผู้ว่าจ้าง</p>
              <p><span className="font-semibold">ชื่อลูกค้า:</span> <span className="font-bold">{job.customerName}</span></p>
              <p><span className="font-semibold">โทรศัพท์:</span> {job.phone} {job.contactName ? `(ติดต่อ: ${job.contactName})` : ''}</p>
              <p style={{ overflowWrap: 'anywhere' }}><span className="font-semibold">ที่อยู่:</span> {job.address}</p>
            </div>
            <div>
              <p className="ps-box-title" style={{ fontSize: '1em', marginBottom: '0.3em' }}>ข้อมูลเครื่องซ่อมที่ประเมิน ({jobItems.length} เครื่อง)</p>
              {jobItems.map((it, idx) => (
                <p key={it.id} style={{ overflowWrap: 'anywhere' }}>
                  {jobItems.length > 1 ? `${idx + 1}. ` : ''}
                  <span className="font-semibold">{it.machineType}</span> {formatBrandModel(it)}
                  {it.serialNo && it.serialNo !== '-' ? ` (S/N: ${it.serialNo})` : ''} — อาการ: {it.symptom}
                </p>
              ))}
            </div>
          </div>

          <div className="ps-gap-top">
            <table className="ps-table ps-table-quote">
              <thead>
                <tr>
                  <th className="text-center" style={{ width: '7%' }}>ลำดับ</th>
                  <th className="text-left">รายการอะไหล่ / รายละเอียดค่าบริการซ่อม</th>
                  <th className="text-center" style={{ width: '10%' }}>จำนวน</th>
                  <th className="text-center" style={{ width: '10%' }}>หน่วย</th>
                  <th className="text-right" style={{ width: '15%' }}>ราคา/หน่วย</th>
                  <th className="text-right" style={{ width: '17%' }}>จำนวนเงิน (บาท)</th>
                </tr>
              </thead>
              <tbody>
                {quoteLines.map((line, idx) => {
                  const amount = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0)
                  return (
                    <tr key={line.id}>
                      <td className="text-center">{idx + 1}</td>
                      <td>{line.description || '—'}</td>
                      <td className="text-center">{line.qty}</td>
                      <td className="text-center">{line.unit}</td>
                      <td className="text-right">{fmtMoney(Number(line.unitPrice) || 0)}</td>
                      <td className="text-right font-semibold">{fmtMoney(amount)}</td>
                    </tr>
                  )
                })}
                {quoteVat ? (
                  <>
                    <tr>
                      <td colSpan={5} className="text-right font-semibold">
                        รวมเป็นเงินก่อนภาษีมูลค่าเพิ่ม
                      </td>
                      <td className="text-right">{fmtMoney(quoteSubtotal)}</td>
                    </tr>
                    <tr>
                      <td colSpan={5} className="text-right font-semibold">
                        ภาษีมูลค่าเพิ่ม (VAT 7%)
                      </td>
                      <td className="text-right">{fmtMoney(quoteVatAmount)}</td>
                    </tr>
                  </>
                ) : null}
                <tr className="ps-total-quote">
                  <td colSpan={5} className="text-right">
                    จำนวนเงินรวมทั้งสิ้น (บาท)
                  </td>
                  <td className="text-right underline">{fmtMoney(quoteGrandTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {quoteNote.trim() && (
            <div className="ps-terms" style={{ whiteSpace: 'pre-line' }}>
              <p className="font-bold" style={{ marginBottom: '0.2em' }}>หมายเหตุและเงื่อนไขการเสนอราคา:</p>
              <p>{quoteNote}</p>
            </div>
          )}

          <div className="ps-sig-grid-2">
            <div>
              <p className="font-bold">อนุมัติสั่งซ่อมตามรายการข้างต้น (ลูกค้า / ผู้มีอำนาจลงนาม)</p>
              <div className="ps-sig-line-quote" />
              <p className="ps-sig-name">( .................................................. )</p>
              <p className="ps-sig-date">วันที่อนุมัติ ........ / ........ / ............</p>
            </div>
            <div>
              <p className="font-bold">ผู้เสนอราคา ({company.nameTh})</p>
              <div className="ps-sig-line-quote" />
              <p className="ps-sig-name">( {profileName(currentUser?.id || job.receivedBy)} )</p>
              <p className="ps-sig-date">
                วันที่ {new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== หน้าจอปกติบนเว็บ (ซ่อนตอนพิมพ์) ==================== */}
      <div className="print:hidden">
        <div className="no-print mb-4 flex items-center justify-between gap-2">
          <Link to="/jobs" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> กลับไปรายการงานซ่อม
          </Link>
        </div>

        {warrantyMatches.length > 0 && (
          <div className="mb-4 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 text-amber-950 shadow-xs dark:border-amber-600/80 dark:bg-amber-950/50 dark:text-amber-100">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                <ShieldCheck className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 text-xs">
                <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  แจ้งเตือน: ลูกค้ารายนี้อยู่ในระยะรับประกันอะไหล่ 1 เดือน (30 วัน)
                </p>
                <p className="mt-0.5 text-amber-900/90 dark:text-amber-100/90">
                  พบประวัติปิดงานซ่อมล่าสุดเมื่อ{' '}
                  <strong>{fmtDateTime(warrantyMatches[0].completedAt)}</strong> (ผ่านมา{' '}
                  <strong>{warrantyMatches[0].daysAgo} วัน</strong> · เหลือประกันอีก{' '}
                  <strong>{warrantyMatches[0].remainingDays} วัน</strong>) — กรุณาตรวจสอบว่าเป็นอาการเดิม/อะไหล่เดิมหรือไม่ก่อนคิดค่าใช้จ่าย
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {warrantyMatches.map((m) => (
                    <Link
                      key={m.job.id}
                      to="/jobs/$jobId"
                      params={{ jobId: m.job.id }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100"
                    >
                      ดูใบงานเดิม {m.job.jobNo} ({formatBrandModel(m.job)} · {m.job.symptom})
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        <div ref={menuContainerRef} className="ticket-edge relative mb-4 overflow-visible rounded-2xl bg-sidebar p-4 text-sidebar-accent-foreground sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-ticket text-xl font-bold tracking-wide text-sidebar-primary">{job.jobNo}</p>
              <h1 className="mt-0.5 font-display text-3xl font-bold tracking-tight">{job.customerName}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-sidebar-foreground/80">
                <span>
                  รับแจ้ง {fmtDateTime(job.receivedAt)} · โดย {profileName(job.receivedBy)}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-semibold',
                    elapsedInfo.tone === 'danger' && 'bg-destructive text-white',
                    elapsedInfo.tone === 'warn' && 'bg-amber-400 text-amber-950',
                    elapsedInfo.tone === 'done' && 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40',
                    elapsedInfo.tone === 'normal' && 'bg-sidebar-accent text-sidebar-foreground',
                  )}
                >
                  {elapsedInfo.label}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={job.status} className="whitespace-nowrap px-3 py-1 text-sm font-semibold" />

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
                    title="คลิกเพื่อเปลี่ยนระดับความเร่งด่วน"
                  >
                    <span>{changingUrgency ? 'กำลังบันทึก...' : URGENCY_LABEL[job.urgency]}</span>
                    <ChevronDown className={cn('size-3.5 transition-transform', openMenu === 'URGENCY' && 'rotate-180')} />
                  </button>

                  {openMenu === 'URGENCY' && (
                    <div
                      role="menu"
                      className="absolute left-0 top-full z-50 mt-1.5 w-48 origin-top-left rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg sm:left-auto sm:right-0 sm:origin-top-right"
                    >
                      <p className="px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">
                        เปลี่ยนความเร่งด่วน
                      </p>
                      {(Object.keys(URGENCY_LABEL) as Urgency[]).map((u) => {
                        const isActive = u === job.urgency
                        const isHigh = u === 'URGENT' || u === 'HIGH'
                        return (
                          <button
                            key={u}
                            type="button"
                            role="menuitem"
                            onClick={() => handleQuickUrgencyChange(u)}
                            className={cn(
                              'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted',
                              isActive && 'bg-muted/70 font-semibold',
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'size-2 rounded-full',
                                  isHigh ? 'bg-destructive' : 'bg-slate-400',
                                )}
                              />
                              {URGENCY_LABEL[u]}
                            </span>
                            {isActive && <Check className="size-3.5 text-primary" />}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <span className={cn('whitespace-nowrap rounded-full px-3 py-1 text-sm', job.urgency === 'URGENT' || job.urgency === 'HIGH' ? 'bg-destructive text-white' : 'bg-sidebar-accent')}>
                  {URGENCY_LABEL[job.urgency]}
                </span>
              )}
            </div>
          </div>

          {/* ==================== แถบปุ่มคำสั่ง: ปุ่มหลัก + สถานะอื่น ▾ + คัดลอกสรุปงาน ==================== */}
          <div className="no-print mt-4 flex flex-wrap items-center gap-2">
            {primaryNextStatus && (canWork || role === 'FRONT') ? (
              <div className="relative inline-flex items-center">
                <Button
                  type="button"
                  disabled={Boolean(changingStatusTo) || isClosing || revertingStatus}
                  onClick={() => handleQuickStatusChange(primaryNextStatus)}
                  className={cn(
                    'whitespace-nowrap shrink-0 bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90',
                    secondaryNextStatuses.length > 0 && 'rounded-r-none border-r border-sidebar-primary-foreground/25 pr-3',
                  )}
                >
                  <span>
                    {changingStatusTo === primaryNextStatus ? 'กำลังบันทึก...' : primaryButtonLabel}
                  </span>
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
                      className="whitespace-nowrap shrink-0 rounded-l-none px-2.5 text-xs font-semibold"
                    >
                      <span>สถานะอื่น</span>
                      <ChevronDown className={cn('ml-1 size-4 transition-transform', openMenu === 'STATUS' && 'rotate-180')} />
                    </Button>

                    {openMenu === 'STATUS' && (
                      <>
                        <div
                          className="fixed inset-0 z-40 bg-black/40 sm:hidden"
                          onClick={() => setOpenMenu(null)}
                        />
                        <div
                          role="menu"
                          className={cn(
                            'z-50 border border-border bg-popover p-2 text-popover-foreground shadow-xl',
                            'fixed inset-x-0 bottom-0 rounded-t-2xl sm:static sm:inset-auto sm:mt-1.5 sm:w-72 sm:rounded-xl sm:p-1.5 sm:shadow-lg sm:absolute sm:left-0 sm:top-full',
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between px-2 py-1 sm:px-2.5">
                            <p className="text-[11px] font-semibold text-muted-foreground">
                              เปลี่ยนสถานะใบงาน
                            </p>
                            <button
                              type="button"
                              onClick={() => setOpenMenu(null)}
                              className="rounded-md p-1 text-muted-foreground hover:bg-muted sm:hidden"
                              aria-label="ปิดเมนูสถานะ"
                            >
                              <X className="size-4" />
                            </button>
                          </div>

                          {normalSecondaryStatuses.map((s) => {
                            const countsAsApproved =
                              job.status === 'WAITING_APPROVAL' && s === 'WAITING_PARTS'
                            return (
                              <button
                                key={s}
                                type="button"
                                role="menuitem"
                                onClick={() => handleQuickStatusChange(s)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted sm:py-2"
                              >
                                <div className="min-w-0">
                                  <StatusBadge status={s} />
                                  {countsAsApproved && (
                                    <p className="mt-0.5 text-[10px] font-medium text-emerald-700">
                                      (นับรวมว่าลูกค้าอนุมัติแล้ว)
                                    </p>
                                  )}
                                </div>
                                <span className="shrink-0 text-[11px] text-primary">
                                  {s === 'COMPLETED' ? 'ยืนยันปิดงาน...' : 'เปลี่ยนทันที →'}
                                </span>
                              </button>
                            )
                          })}

                          {riskySecondaryStatuses.length > 0 && (
                            <>
                              <div className="my-1.5 border-t border-border" />
                              {riskySecondaryStatuses.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleQuickStatusChange(s)}
                                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 sm:py-2"
                                >
                                  <StatusBadge status={s} />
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

            <Button
              type="button"
              variant="secondary"
              onClick={handleCopyJobSummary}
              className="whitespace-nowrap shrink-0"
            >
              {copiedSummary ? (
                <Check className="mr-1.5 size-4 text-emerald-600" />
              ) : (
                <Copy className="mr-1.5 size-4" />
              )}
              {copiedSummary ? '✓ คัดลอกแล้ว' : '📋 คัดลอกสรุปงาน'}
            </Button>

            {/* เมนู 1: การดำเนินการ */}
            <div className="relative">
              <Button
                type="button"
                variant="secondary"
                aria-expanded={openMenu === 'ACTION'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((prev) => (prev === 'ACTION' ? null : 'ACTION'))}
                className="whitespace-nowrap shrink-0"
              >
                {copiedLine ? (
                  <Check className="mr-1.5 size-4 text-emerald-600" />
                ) : (
                  <MoreHorizontal className="mr-1.5 size-4" />
                )}
                {copiedLine ? 'คัดลอกแจ้งช่างแล้ว!' : 'การดำเนินการ'}
                <ChevronDown className={cn('ml-1.5 size-4 transition-transform', openMenu === 'ACTION' && 'rotate-180')} />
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
                        onClick={handleRevertStatus}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-amber-700 transition-colors hover:bg-amber-50 disabled:opacity-50"
                      >
                        <Undo2 className="size-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {revertingStatus ? 'กำลังย้อนสถานะ...' : 'ย้อนสถานะก่อนหน้า'}
                          </p>
                          <p className="truncate text-[10px] text-amber-700/80">
                            กลับเป็น: {STATUS_LABEL[previousStatus]}
                          </p>
                        </div>
                      </button>
                    </>
                  )}

                  <div className="my-1 border-t border-border" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleCopyTechLine}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#059b43] transition-colors hover:bg-emerald-50"
                  >
                    {copiedLine ? <Check className="size-4" /> : <Copy className="size-4" />}
                    <span>{copiedLine ? 'คัดลอกข้อความแล้ว!' : 'คัดลอกแจ้งช่างใน LINE'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* เมนู 2: พิมพ์เอกสาร */}
            <div className="relative">
              <Button
                type="button"
                variant="secondary"
                aria-expanded={openMenu === 'PRINT'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((prev) => (prev === 'PRINT' ? null : 'PRINT'))}
                className="whitespace-nowrap shrink-0"
              >
                <Printer className="mr-1.5 size-4" />
                พิมพ์เอกสาร
                <ChevronDown className={cn('ml-1.5 size-4 transition-transform', openMenu === 'PRINT' && 'rotate-180')} />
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
                      <p className="text-[10px] text-muted-foreground">ฟอร์มบันทึกซ่อม + ตารางอะไหล่ (A4)</p>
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
              <dl className="grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                <Item label="เบอร์โทรศัพท์" value={<a href={`tel:${job.phone}`} className="font-ticket text-primary hover:underline">{job.phone}</a>} />
                <Item label="ผู้ติดต่อ" value={job.contactName} />
                <Item label="ที่อยู่ / สถานที่ติดตั้ง" value={job.address} wide />
                <Item
                  label="วันที่นัดหมาย"
                  value={
                    job.appointmentAt ? (
                      <span className={cn(isOverdue(job) && 'font-semibold text-destructive')}>
                        {fmtDateTime(job.appointmentAt)}
                        {isOverdue(job) && ' (เกินนัด)'}
                      </span>
                    ) : isUnscheduledAssign ? (
                      <span className="whitespace-nowrap font-semibold text-rose-600">ยังไม่ระบุ</span>
                    ) : (
                      undefined
                    )
                  }
                  wide
                />
                <Item label="หมายเหตุ" value={job.note} wide />
              </dl>
              {job.photos > 0 && (
                <p className="no-print mt-3 flex items-center gap-2 rounded-lg bg-secondary/60 px-3 py-1.5 text-xs text-muted-foreground">
                  <Camera className="size-4" /> รูปภาพประกอบ {job.photos} รูป
                </p>
              )}
            </Panel>

            <Panel
              title={`รายการเครื่องซ่อม (${jobItems.length} เครื่อง)`}
              action={
                canEditCustomer && !closed ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditCustomerOpen(true)}
                    className="no-print h-8 text-xs"
                  >
                    <Plus className="mr-1 size-3.5" /> เพิ่ม / แก้ไขเครื่องซ่อม
                  </Button>
                ) : undefined
              }
            >
              <div className="grid gap-3">
                {jobItems.map((it, idx) => (
                  <div
                    key={it.id}
                    className={cn(
                      'rounded-xl border border-border/80 bg-muted/25 p-3',
                      jobItems.length > 1 && 'relative',
                    )}
                  >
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
                      {it.purchaseDate && (
                        <Item label="วันที่ซื้อ / ประกัน" value={it.purchaseDate} />
                      )}
                      <Item label="อาการเสีย" value={<span className="font-semibold text-foreground">{it.symptom}</span>} wide />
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold text-foreground">{item.title}</p>
                        <span className="rounded border border-border bg-background px-1.5 py-0.5 font-ticket text-[10px] text-muted-foreground">
                          พบคำ: {item.matchedBy}
                        </span>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div>
                          <p className="font-semibold text-muted-foreground">สาเหตุที่เป็นไปได้:</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-foreground/90">
                            {item.possibleCauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-muted-foreground">คำถามแนะนำสำหรับช่าง/แอดมิน:</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-foreground/90">
                            {item.recommendedQuestions.map((q, i) => (
                              <li key={i}>{q}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            <div ref={repairNotesRef}>
              <RepairNotes job={job} items={jobItems} editable={canWork && !closed} />
            </div>

            <Panel title="อะไหล่ที่ใช้">
              {job.parts.length === 0 ? (
                <p className="text-xs text-muted-foreground">ยังไม่มีการเบิกอะไหล่สำหรับงานนี้</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {job.parts.map((p, i) => {
                    const item = inventory.find((x) => x.id === p.partId)
                    return (
                      <li key={i} className="flex items-center justify-between gap-2 py-1.5">
                        <div>
                          <p className="font-medium">{item?.name || 'อะไหล่'}</p>
                          <p className="font-ticket text-[10px] text-muted-foreground">{item?.code} · {fmtDateTime(p.at)} · {profileName(p.by)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-ticket">× {p.qty} {item?.unit}</span>
                          {canWork && !closed && p.qty > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={returningPartIdx === i}
                              onClick={() => handleReturnPart(p.partId, p.qty, item?.name || 'อะไหล่', i)}
                              className="no-print h-7 px-2 text-[11px] text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                              title="คืนอะไหล่รายการนี้กลับเข้าสต๊อก"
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
                  return (
                    <li key={h.id || i} className="relative pb-4 pl-4 last:pb-1">
                      <span
                        className={cn(
                          'absolute -left-[7px] top-1 size-3 rounded-full ring-4 ring-card',
                          isCallLog ? 'bg-blue-500' : isRevertLog ? 'bg-amber-500' : i === 0 ? 'bg-highlight' : 'bg-border',
                        )}
                      />
                      <p className="text-xs font-semibold">
                        {isCallLog ? (
                          <span className="text-blue-700">บันทึกการโทรติดตามลูกค้า</span>
                        ) : isRevertLog ? (
                          <span className="text-amber-700">
                            ย้อนสถานะ: {h.from ? <>{STATUS_LABEL[h.from as JobStatus]} → </> : null}
                            {STATUS_LABEL[h.to as JobStatus] || h.to}
                          </span>
                        ) : (
                          <>
                            {h.from ? <>{STATUS_LABEL[h.from as JobStatus]} → </> : null}
                            {STATUS_LABEL[h.to as JobStatus] || h.to}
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
                              : isRevertLog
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

      {/* Dialogs: Quote, CallLog, EditCustomer, CompleteJob, CancelJob, IssuePart */}
      <Dialog open={quoteOpen} onOpenChange={setQuoteOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="size-5 text-primary" /> จัดทำใบเสนอราคา / ประเมินค่าซ่อม (<JobNo>QT-{job.jobNo}</JobNo>)
            </DialogTitle>
            <DialogDescription>
              ระบุรายการอะไหล่และค่าบริการซ่อมเพื่อสั่งพิมพ์ใบเสนอราคาขนาด A4 ให้ลูกค้าอนุมัติ
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-primary">ดึงรายการอะไหล่จากสต๊อกเข้าใบเสนอราคา</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSyncJobPartsToQuote}
                  className="h-7 bg-background px-2.5 text-[11px]"
                >
                  <RefreshCw className="mr-1 size-3" /> ซิงก์อะไหล่ที่เบิกในใบงาน ({job.parts.filter((p) => p.qty > 0).length})
                </Button>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  aria-label="เลือกอะไหล่จากสต๊อก"
                  className="native-select flex-1 bg-background text-xs"
                  value={quoteStockPartId}
                  onChange={(e) => setQuoteStockPartId(e.target.value)}
                >
                  <option value="">— เลือกอะไหล่จากสต๊อก ({inventory.length} รายการ) —</option>
                  {inventory.map((inv) => {
                    const p = Number(
                      (inv as { price?: number; sellPrice?: number; cost?: number }).price ??
                        (inv as { price?: number; sellPrice?: number; cost?: number }).sellPrice ??
                        (inv as { price?: number; sellPrice?: number; cost?: number }).cost ??
                        0,
                    )
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.code} · {inv.name} (คงเหลือ {inv.onHand} {inv.unit}
                        {p > 0 ? ` · ${fmtMoney(p)} บ.` : ''})
                      </option>
                    )
                  })}
                </select>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddStockToQuote}
                  disabled={!quoteStockPartId}
                  className="h-10 shrink-0 text-xs"
                >
                  <Plus className="mr-1 size-3.5" /> เพิ่มจากสต๊อก
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-foreground">รายการประเมินราคา ({quoteLines.length} รายการ)</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() =>
                  setQuoteLines((prev) => [
                    ...prev,
                    { id: `line-${Date.now()}`, source: 'CUSTOM', description: '', qty: 1, unit: 'ชิ้น', unitPrice: 0 },
                  ])
                }
              >
                <Plus className="mr-1 size-3.5" /> เพิ่มรายการพิมพ์เอง
              </Button>
            </div>

            <div className="grid gap-2.5">
              {quoteLines.map((line, idx) => {
                const rowSum = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0)
                return (
                  <div key={line.id} className="grid gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                    <div className="flex items-start gap-2">
                      <div className="flex-1">
                        <Field label={`รายการที่ ${idx + 1}${line.source === 'JOB_PART' ? ' (จากอะไหล่ในใบงาน)' : ''}`} htmlFor={`q-desc-${idx}`}>
                          <Input
                            id={`q-desc-${idx}`}
                            value={line.description}
                            onChange={(e) =>
                              setQuoteLines((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, source: 'CUSTOM', description: e.target.value } : item)),
                              )
                            }
                            placeholder="ชื่ออะไหล่ หรือ ค่าบริการซ่อม"
                          />
                        </Field>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={quoteLines.length <= 1}
                        onClick={() => setQuoteLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="mt-6 shrink-0 text-destructive hover:bg-destructive/10"
                        title="ลบรายการ"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <Field label="จำนวน" htmlFor={`q-qty-${idx}`}>
                        <Input
                          id={`q-qty-${idx}`}
                          type="number"
                          min={1}
                          value={line.qty}
                          onChange={(e) =>
                            setQuoteLines((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, source: 'CUSTOM', qty: Number(e.target.value) } : item)),
                            )
                          }
                        />
                      </Field>
                      <Field label="หน่วย" htmlFor={`q-unit-${idx}`}>
                        <Input
                          id={`q-unit-${idx}`}
                          value={line.unit}
                          onChange={(e) =>
                            setQuoteLines((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, source: 'CUSTOM', unit: e.target.value } : item)),
                            )
                          }
                        />
                      </Field>
                      <Field label={`ราคา/หน่วย (${fmtMoney(rowSum)})`} htmlFor={`q-price-${idx}`}>
                        <Input
                          id={`q-price-${idx}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(e) =>
                            setQuoteLines((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, source: 'CUSTOM', unitPrice: Number(e.target.value) } : item)),
                            )
                          }
                        />
                      </Field>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="กำหนดยืนราคา (วัน)" htmlFor="q-valid-days">
                <Input
                  id="q-valid-days"
                  type="number"
                  min={1}
                  value={quoteValidDays}
                  onChange={(e) => setQuoteValidDays(Number(e.target.value) || 15)}
                />
              </Field>
              <div className="flex items-end pb-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={quoteVat}
                    onChange={(e) => setQuoteVat(e.target.checked)}
                    className="size-4 rounded border-input accent-primary"
                  />
                  คำนวณภาษีมูลค่าเพิ่ม (VAT 7%)
                </label>
              </div>
            </div>

            <Field label="หมายเหตุและเงื่อนไขบนใบเสนอราคา" htmlFor="q-note">
              <Textarea
                id="q-note"
                rows={2}
                value={quoteNote}
                onChange={(e) => setQuoteNote(e.target.value)}
              />
            </Field>

            <div className="rounded-xl border border-border bg-secondary/40 p-3 text-right text-xs">
              <p>รวมเป็นเงิน: <span className="font-semibold">{fmtMoney(quoteSubtotal)} บาท</span></p>
              {quoteVat && <p>VAT 7%: <span className="font-semibold">{fmtMoney(quoteVatAmount)} บาท</span></p>}
              <p className="mt-1 text-base font-bold text-primary">
                ยอดสุทธิรวมทั้งสิ้น: {fmtMoney(quoteGrandTotal)} บาท
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setQuoteOpen(false)}>
              ปิด
            </Button>
            <Button type="button" onClick={handlePrintQuote}>
              <Printer className="mr-1.5 size-4" /> สั่งพิมพ์ใบเสนอราคา (A4)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CallLogDialog job={job} open={callLogOpen} onOpenChange={setCallLogOpen} />
      <EditCustomerDialog job={job} open={editCustomerOpen} onOpenChange={setEditCustomerOpen} />
      <CompleteJobDialog
        job={job}
        open={completeDialogOpen}
        onOpenChange={setCompleteDialogOpen}
        isClosing={isClosing}
        setIsClosing={setIsClosing}
      />
      <CancelJobDialog job={job} open={cancelDialogOpen} onOpenChange={setCancelDialogOpen} />
      <IssuePartDialog job={job} open={partOpen} onOpenChange={setPartOpen} />
    </div>
  )
}

function Item({ label, value, wide }: { label: string; value?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && 'sm:col-span-2')}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{value || '—'}</dd>
    </div>
  )
}

function CallLogDialog({
  job,
  open,
  onOpenChange,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { changeStatus } = useAppStore()
  const [callNote, setCallNote] = React.useState('')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>บันทึกการโทรติดตามลูกค้า</DialogTitle>
          <DialogDescription>
            โทรหา <span className="font-semibold text-foreground">{job.customerName}</span> ({job.phone}) — บันทึกประวัติลงไทม์ไลน์ใบงาน <JobNo>{job.jobNo}</JobNo>
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault()
            const trimmed = callNote.trim()
            if (!trimmed) return toast.error('กรุณาระบุรายละเอียดผลการโทรติดต่อ')
            const res = await changeStatus(job.id, job.status, `📞 ${trimmed}`)
            if (!res.ok) return toast.error(res.error)
            toast.success('บันทึกประวัติการโทรเรียบร้อยแล้ว')
            setCallNote('')
            onOpenChange(false)
          }}
        >
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">เลือกข้อความด่วน:</p>
            <div className="flex flex-wrap gap-1.5">
              {CALL_LOG_TEMPLATES.map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setCallNote(tpl)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                    callNote === tpl
                      ? 'border-blue-500 bg-blue-50 font-semibold text-blue-900'
                      : 'border-border bg-muted/50 text-foreground hover:bg-muted',
                  )}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </div>
          <Field label="รายละเอียดผลการโทร / ข้อตกลงกับลูกค้า" htmlFor="call-log-note" required>
            <Textarea
              id="call-log-note"
              rows={3}
              placeholder="เช่น โทรแจ้งค่าอะไหล่ 1,250 บาท ลูกค้าตกลงซ่อม นัดเข้าวันศุกร์ 10:00 น."
              value={callNote}
              onChange={(e) => setCallNote(e.target.value)}
              required
            />
          </Field>
          <DialogFooter>
            <Button type="submit" size="lg">
              <PhoneCall className="mr-1.5 size-4" /> บันทึกประวัติการโทร
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RepairNotes({
  job,
  items,
  editable,
}: {
  job: RepairJob
  items: NormalizedJobItem[]
  editable: boolean
}) {
  const { updateJob } = useAppStore()
  const [saving, setSaving] = React.useState(false)
  const [notesByItem, setNotesByItem] = React.useState<
    Record<string, { diagnosis: string; resolution: string; result: string }>
  >({})

  const itemsSignature = React.useMemo(
    () =>
      items
        .map((it) => `${it.id}:${it.diagnosis ?? ''}:${it.resolution ?? ''}:${it.result ?? ''}`)
        .join('|'),
    [items],
  )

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
  }, [job.id, itemsSignature])

  const updateField = (itemId: string, field: 'diagnosis' | 'resolution' | 'result', value: string) => {
    setNotesByItem((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] ?? { diagnosis: '', resolution: '', result: '' }),
        [field]: value,
      },
    }))
  }

  return (
    <Panel title={items.length > 1 ? `ผลการตรวจสอบและการซ่อม (${items.length} เครื่อง)` : 'ผลการตรวจสอบและการซ่อม'}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setSaving(true)
          try {
            const itemResults = items.map((it) => {
              const entry = notesByItem[it.id] ?? { diagnosis: '', resolution: '', result: '' }
              return {
                id: it.id,
                diagnosis: entry.diagnosis.trim() || null,
                resolution: entry.resolution.trim() || null,
                result: entry.result.trim() || null,
              }
            })

            const summaryDiagnosis =
              items.length > 1
                ? items
                    .map((it, i) => {
                      const d = notesByItem[it.id]?.diagnosis?.trim()
                      return d ? `เครื่องที่ ${i + 1} (${it.machineType}): ${d}` : ''
                    })
                    .filter(Boolean)
                    .join('\n') || null
                : itemResults[0]?.diagnosis ?? null

            const summaryResolution =
              items.length > 1
                ? items
                    .map((it, i) => {
                      const r = notesByItem[it.id]?.resolution?.trim()
                      return r ? `เครื่องที่ ${i + 1} (${it.machineType}): ${r}` : ''
                    })
                    .filter(Boolean)
                    .join('\n') || null
                : itemResults[0]?.resolution ?? null

            const summaryResult =
              items.length > 1
                ? items
                    .map((it, i) => {
                      const res = notesByItem[it.id]?.result?.trim()
                      return res ? `เครื่องที่ ${i + 1}: ${res}` : ''
                    })
                    .filter(Boolean)
                    .join(' | ') || null
                : itemResults[0]?.result ?? null

            const res = await updateJob(job.id, {
              diagnosis: summaryDiagnosis,
              resolution: summaryResolution,
              result: summaryResult,
              itemResults,
            } as Record<string, unknown>)

            if (res.ok) toast.success('บันทึกผลการซ่อมครบทุกเครื่องแล้ว')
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

          return (
            <div
              key={it.id}
              className={cn(
                'grid gap-3',
                items.length > 1 && 'rounded-xl border border-border/80 bg-muted/20 p-3',
              )}
            >
              {items.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-1.5">
                  <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                    เครื่องที่ {idx + 1}: {it.machineType} ({formatBrandModel(it)})
                  </span>
                  <span className="text-[11px] text-muted-foreground">อาการ: {it.symptom}</span>
                </div>
              )}

              {editable ? (
                <>
                  <Field label="ผลการตรวจสอบ" htmlFor={`diagnosis-${it.id}`}>
                    <Textarea
                      id={`diagnosis-${it.id}`}
                      value={entry.diagnosis}
                      onChange={(e) => updateField(it.id, 'diagnosis', e.target.value)}
                      rows={2}
                      placeholder="ระบุสาเหตุหรืออาการเสียที่ตรวจพบ..."
                    />
                  </Field>
                  <Field label="วิธีแก้ไข" htmlFor={`resolution-${it.id}`}>
                    <Textarea
                      id={`resolution-${it.id}`}
                      value={entry.resolution}
                      onChange={(e) => updateField(it.id, 'resolution', e.target.value)}
                      rows={2}
                      placeholder="ระบุขั้นตอนการซ่อมหรือการเปลี่ยนอะไหล่..."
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
                      {hasCustomResult && (
                        <option value={entry.result}>{entry.result}</option>
                      )}
                      {REPAIR_RESULT_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              ) : (
                <>
                  <Item label="ผลการตรวจสอบ" value={it.diagnosis} />
                  <Item label="วิธีแก้ไข" value={it.resolution} />
                  <Item label="ผลการซ่อม" value={it.result} />
                </>
              )}
            </div>
          )
        })}

        {editable && (
          <Button type="submit" variant="outline" disabled={saving} className="no-print w-fit">
            <Save /> {saving ? 'กำลังบันทึก...' : items.length > 1 ? 'บันทึกผลซ่อมทั้งหมด' : 'บันทึกผล'}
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
            if (!id) return toast.error('กรุณาเลือกช่าง')
            const res = await assignTechnician(job.id, id)
            if (!res.ok) return toast.error(res.error)
            toast.success(`มอบหมายให้ ${profileName(id)} แล้ว`)
          }}
        >
          <select name="tech" aria-label="เลือกช่าง" className="native-select" defaultValue={job.technicianId ?? ''}>
            <option value="">— เลือกช่าง —</option>
            {techs.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
          </select>
          <Button type="submit" className="h-11 md:h-10">มอบหมาย</Button>
        </form>
      ) : (
        <p className="text-sm">{job.technicianId ? profileName(job.technicianId) : 'ยังไม่มอบหมาย'}</p>
      )}
    </Panel>
  )
}

function BarcodeScannerDialog({
  open,
  onOpenChange,
  onDetected,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onDetected: (code: string) => void
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [manualCode, setManualCode] = React.useState('')

  React.useEffect(() => {
    if (!open) {
      setErrorMsg(null)
      setManualCode('')
      return
    }

    let stream: MediaStream | null = null
    let timer: number | null = null
    let stopZxing: (() => void) | null = null
    let cancelled = false
    let handled = false

    const finishWithCode = (raw: string) => {
      if (handled || cancelled) return
      const value = cleanSerialCode(raw)
      if (!value) return
      handled = true
      stopZxing?.()
      if (timer) window.clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
      onDetected(value)
      onOpenChange(false)
    }

    const startScanner = async () => {
      const videoEl = videoRef.current
      if (!videoEl) return

      try {
        const zxingModule = await import('@zxing/browser')
        if (cancelled) return

        const ReaderCtor = zxingModule.BrowserMultiFormatReader
        if (ReaderCtor) {
          const reader = new ReaderCtor()
          const controls = await reader.decodeFromConstraints(
            {
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            },
            videoEl,
            (result) => {
              const text = result?.getText?.()
              if (text) finishWithCode(text)
            },
          )
          stopZxing = () => {
            try {
              controls.stop()
            } catch {
              // ignore cleanup error
            }
          }
          if (cancelled) stopZxing()
          return
        }
      } catch {
        // fallback to native getUserMedia + BarcodeDetector below
      }

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setErrorMsg('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง สามารถใช้ปืนยิงบาร์โค้ดสแกนใส่ช่องด้านล่างได้ทันที')
          return
        }

        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        })

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        videoEl.srcObject = stream
        await videoEl.play().catch(() => {})

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
            }
          }
        ).BarcodeDetector

        if (!BarcodeDetectorCtor) {
          setErrorMsg('อุปกรณ์นี้ไม่รองรับการอ่านบาร์โค้ดอัตโนมัติผ่านกล้อง กรุณาใช้ปืนยิงบาร์โค้ดหรือพิมพ์รหัสในช่องด้านล่าง')
          return
        }

        const detector = new BarcodeDetectorCtor({
          formats: ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'itf', 'codabar'],
        })

        timer = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return
          try {
            const barcodes = await detector.detect(videoRef.current)
            const found = barcodes.find((b) => b.rawValue && cleanSerialCode(b.rawValue))
            if (found?.rawValue) finishWithCode(found.rawValue)
          } catch {
            // ignore frame error
          }
        }, 250)
      } catch {
        if (!cancelled) {
          setErrorMsg('ไม่สามารถเข้าถึงกล้องได้ (กรุณาอนุญาตสิทธิ์กล้อง หรือใช้ปืนยิงบาร์โค้ดในช่องด้านล่าง)')
        }
      }
    }

    startScanner()

    return () => {
      cancelled = true
      stopZxing?.()
      if (timer) window.clearInterval(timer)
      if (stream) stream.getTracks().forEach((t) => t.stop())
    }
  }, [open, onDetected, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanBarcode className="size-5 text-primary" /> สแกนบาร์โค้ด Serial No. เครื่อง
          </DialogTitle>
          <DialogDescription>
            ส่องกล้องไปที่แถบบาร์โค้ดหรือ QR Code บนป้ายเนมเพลตของเครื่องซักผ้า/เครื่องใช้ไฟฟ้า (ระบบจะตัดคำนำหน้า S/N และ URL ให้อัตโนมัติ)
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
            <video ref={videoRef} playsInline muted className="size-full object-cover" />
            {!errorMsg && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-24 w-4/5 rounded-lg border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
            )}
          </div>

          {errorMsg && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {errorMsg}
            </p>
          )}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const val = cleanSerialCode(manualCode)
              if (!val) return
              onDetected(val)
              onOpenChange(false)
            }}
          >
            <Input
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="ยิงปืนสแกนบาร์โค้ด หรือพิมพ์ S/N ที่นี่..."
              className="font-ticket"
            />
            <Button type="submit" disabled={!manualCode.trim()}>
              ใช้รหัสนี้
            </Button>
          </form>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            ยกเลิก
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface EditableMachineItem {
  id: string
  machineType: string
  brand: string
  model: string
  serialNo: string
  symptom: string
  details: string
}

function EditCustomerDialog({
  job,
  open,
  onOpenChange,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { updateJob } = useAppStore()
  const [thaiDb, setThaiDb] = React.useState<ThaiAddressEntry[]>([])
  const [loadingThaiDb, setLoadingThaiDb] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [scanTargetIdx, setScanTargetIdx] = React.useState<number | null>(null)

  const initialParsed = React.useMemo(() => parseThaiAddress(job.address), [job.address])
  const [addressDetail, setAddressDetail] = React.useState(initialParsed.addressDetail)
  const [province, setProvince] = React.useState(initialParsed.province)
  const [amphoe, setAmphoe] = React.useState(initialParsed.amphoe)
  const [district, setDistrict] = React.useState(initialParsed.district)
  const [zipcode, setZipcode] = React.useState(initialParsed.zipcode)
  const [editItems, setEditItems] = React.useState<EditableMachineItem[]>([])

  React.useEffect(() => {
    if (!open) return
    const parsed = parseThaiAddress(job.address)
    setAddressDetail(parsed.addressDetail)
    setProvince(parsed.province)
    setAmphoe(parsed.amphoe)
    setDistrict(parsed.district)
    setZipcode(parsed.zipcode)

    const currentItems = getJobItems(job).map((it) => ({
      id: it.id,
      machineType: it.machineType === '—' ? '' : it.machineType,
      brand: it.brand === '-' ? '' : it.brand,
      model: cleanModel(it.model),
      serialNo: it.serialNo === '-' ? '' : (it.serialNo || ''),
      symptom: it.symptom === '—' ? '' : it.symptom,
      details: it.details || '',
    }))
    setEditItems(currentItems)

    if (thaiDb.length > 0) return
    let active = true
    setLoadingThaiDb(true)
    fetch('https://raw.githubusercontent.com/earthchie/jquery.Thailand.js/master/jquery.Thailand.js/database/raw_database/raw_database.json')
      .then((res) => res.json())
      .then((data: ThaiAddressEntry[]) => {
        if (!active) return
        setThaiDb(data)
        setLoadingThaiDb(false)
      })
      .catch(() => {
        if (!active) return
        setLoadingThaiDb(false)
      })
    return () => {
      active = false
    }
  }, [open, job, thaiDb.length])

  const provinces = React.useMemo(() => {
    const set = new Set(thaiDb.map((d) => d.province))
    if (province && province !== UNKNOWN_VALUE) set.add(province)
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'))
  }, [thaiDb, province])

  const amphoes = React.useMemo(() => {
    if (!province || province === UNKNOWN_VALUE) return []
    const set = new Set(thaiDb.filter((d) => d.province === province).map((d) => d.amphoe))
    if (amphoe && amphoe !== UNKNOWN_VALUE) set.add(amphoe)
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'))
  }, [thaiDb, province, amphoe])

  const districts = React.useMemo(() => {
    if (!province || province === UNKNOWN_VALUE || !amphoe || amphoe === UNKNOWN_VALUE) return []
    const list = thaiDb
      .filter((d) => d.province === province && d.amphoe === amphoe)
      .sort((a, b) => a.district.localeCompare(b.district, 'th'))
    if (district && district !== UNKNOWN_VALUE && !list.some((d) => d.district === district)) {
      list.unshift({ district, amphoe, province, zipcode })
    }
    return list
  }, [thaiDb, province, amphoe, district, zipcode])

  const handleDistrictChange = (selectedDistrict: string) => {
    setDistrict(selectedDistrict)
    if (!selectedDistrict || selectedDistrict === UNKNOWN_VALUE) {
      setZipcode('')
      return
    }
    const found = districts.find((d) => d.district === selectedDistrict)
    if (found && found.zipcode) {
      setZipcode(String(found.zipcode))
    }
  }

  const updateEditItem = (index: number, field: keyof EditableMachineItem, value: string) => {
    setEditItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    )
  }

  const addEditItem = () => {
    const first = editItems[0]
    setEditItems((prev) => [
      ...prev,
      {
        id: `new-${Date.now()}-${prev.length}`,
        machineType: first?.machineType || '',
        brand: first?.brand || '',
        model: '',
        serialNo: '',
        symptom: '',
        details: '',
      },
    ])
  }

  const removeEditItem = (index: number) => {
    if (editItems.length <= 1) return
    setEditItems((prev) => prev.filter((_, idx) => idx !== index))
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>แก้ไขข้อมูลลูกค้าและเครื่องซ่อม</DialogTitle>
            <DialogDescription>
              ปรับปรุงรายละเอียดข้อมูลลูกค้า วันนัดหมาย และเพิ่ม/แก้ไขเครื่องซ่อมสำหรับใบงาน <JobNo>{job.jobNo}</JobNo>
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const rawAppt = String(f.get('appointmentAt') || '').trim()
              const appointmentAt = rawAppt ? new Date(rawAppt).toISOString() : undefined

              const validProvince = province && province !== UNKNOWN_VALUE ? province : ''
              const validAmphoe = amphoe && amphoe !== UNKNOWN_VALUE ? amphoe : ''
              const validDistrict = district && district !== UNKNOWN_VALUE ? district : ''

              const isBkk = validProvince === 'กรุงเทพมหานคร'
              const subdistrictPrefix = isBkk ? 'แขวง' : 'ต.'
              const districtPrefix = isBkk ? 'เขต' : 'อ.'
              const provincePrefix = isBkk ? '' : 'จ.'

              const fullAddress = [
                addressDetail.trim(),
                validDistrict ? `${subdistrictPrefix}${validDistrict}` : '',
                validAmphoe ? `${districtPrefix}${validAmphoe}` : '',
                validProvince ? `${provincePrefix}${validProvince}` : '',
                zipcode.trim(),
              ]
                .filter(Boolean)
                .join(' ')

              if (!addressDetail.trim() && !validProvince) {
                return toast.error('กรุณากรอกที่อยู่หรือสถานที่ติดตั้ง')
              }

              if (editItems.length === 0) {
                return toast.error('ต้องมีรายการเครื่องซ่อมอย่างน้อย 1 เครื่อง')
              }

              for (let i = 0; i < editItems.length; i++) {
                const it = editItems[i]
                if (!it.machineType.trim() || !it.brand.trim() || !it.symptom.trim()) {
                  return toast.error(`กรุณากรอกประเภทเครื่อง ยี่ห้อ และอาการเสียของเครื่องที่ ${i + 1} ให้ครบถ้วน`)
                }
              }

              const firstItem = editItems[0]
              const autoScheduled =
                Boolean(appointmentAt) &&
                (job.status === 'WAITING_ASSIGN' || job.status === 'ASSIGNED')

              setSaving(true)
              try {
                const res = await updateJob(job.id, {
                  customerName: String(f.get('customerName')),
                  phone: String(f.get('phone')),
                  contactName: String(f.get('contactName') || ''),
                  address: fullAddress,
                  urgency: String(f.get('urgency') || job.urgency) as Urgency,
                  appointmentAt,
                  ...(autoScheduled ? { status: 'SCHEDULED' as JobStatus } : {}),
                  machineType: firstItem.machineType.trim(),
                  brand: firstItem.brand.trim(),
                  model: firstItem.model.trim(),
                  serialNo: cleanSerialCode(firstItem.serialNo),
                  symptom: firstItem.symptom.trim(),
                  details: firstItem.details.trim(),
                  note: String(f.get('note') || ''),
                  items: editItems.map((it) => ({
                    id: it.id,
                    applianceType: it.machineType.trim(),
                    brand: it.brand.trim(),
                    model: it.model.trim(),
                    serialNumber: cleanSerialCode(it.serialNo) || null,
                    symptom: it.symptom.trim(),
                    details: it.details.trim() || null,
                  })),
                } as Record<string, unknown>)
                if (!res.ok) return toast.error(res.error)
                toast.success(
                  autoScheduled
                    ? `บันทึกการแก้ไขและเปลี่ยนเป็น “${STATUS_LABEL.SCHEDULED}” แล้ว`
                    : `บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว (${editItems.length} เครื่อง)`,
                )
                onOpenChange(false)
              } finally {
                setSaving(false)
              }
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ชื่อลูกค้า" htmlFor="customerName" required>
                <Input id="customerName" name="customerName" defaultValue={job.customerName} required />
              </Field>
              <Field label="เบอร์โทรศัพท์" htmlFor="phone" required>
                <Input id="phone" name="phone" defaultValue={job.phone} required />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="ผู้ติดต่อ" htmlFor="contactName">
                <Input id="contactName" name="contactName" defaultValue={job.contactName || ''} />
              </Field>
              <Field label="ระดับความเร่งด่วน" htmlFor="urgency">
                <select id="urgency" name="urgency" className="native-select" defaultValue={job.urgency}>
                  {(Object.keys(URGENCY_LABEL) as Urgency[]).map((u) => (
                    <option key={u} value={u}>
                      {URGENCY_LABEL[u]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="วันที่นัดหมาย" htmlFor="appointmentAt">
                <Input
                  id="appointmentAt"
                  name="appointmentAt"
                  type="datetime-local"
                  defaultValue={toLocalDateTimeInput(job.appointmentAt)}
                />
              </Field>
            </div>

            <Field label="บ้านเลขที่ / ซอย / ถนน / ชื่อสถานที่" htmlFor="edit-addressDetail">
              <Input
                id="edit-addressDetail"
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="เช่น 123/4 หมู่ 2 ถ.เพชรเกษม"
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="จังหวัด" htmlFor="edit-province">
                <select
                  id="edit-province"
                  className="native-select"
                  value={province}
                  disabled={loadingThaiDb}
                  onChange={(e) => {
                    const val = e.target.value
                    setProvince(val)
                    setAmphoe(UNKNOWN_VALUE)
                    setDistrict(UNKNOWN_VALUE)
                    setZipcode('')
                  }}
                >
                  <option value={UNKNOWN_VALUE}>— ไม่ทราบข้อมูล / ข้าม —</option>
                  {provinces.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </Field>

              <Field label="อำเภอ / เขต" htmlFor="edit-amphoe">
                <select
                  id="edit-amphoe"
                  className="native-select"
                  value={amphoe}
                  disabled={loadingThaiDb}
                  onChange={(e) => {
                    const val = e.target.value
                    setAmphoe(val)
                    setDistrict(UNKNOWN_VALUE)
                    setZipcode('')
                  }}
                >
                  <option value={UNKNOWN_VALUE}>— ไม่ทราบข้อมูล / ข้าม —</option>
                  {amphoes.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ตำบล / แขวง" htmlFor="edit-district">
                <select
                  id="edit-district"
                  className="native-select"
                  value={district}
                  disabled={loadingThaiDb}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                >
                  <option value={UNKNOWN_VALUE}>— ไม่ทราบข้อมูล / ข้าม —</option>
                  {districts.map((d, idx) => (
                    <option key={`${d.district}-${idx}`} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="รหัสไปรษณีย์" htmlFor="edit-zipcode">
                <Input
                  id="edit-zipcode"
                  className="font-ticket"
                  value={zipcode}
                  onChange={(e) => setZipcode(e.target.value)}
                  placeholder="รหัสไปรษณีย์ (ถ้าทราบ)"
                />
              </Field>
            </div>

            <div className="mt-2 border-t border-border pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-foreground">
                  รายการเครื่องซ่อม ({editItems.length} เครื่อง)
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addEditItem}
                  className="h-8 text-xs font-semibold"
                >
                  <Plus className="mr-1 size-3.5" /> เพิ่มเครื่องซ่อม
                </Button>
              </div>

              <div className="grid gap-3">
                {editItems.map((it, idx) => (
                  <div
                    key={it.id}
                    className="grid gap-2.5 rounded-xl border border-border bg-muted/30 p-3"
                  >
                    <div className="flex items-center justify-between border-b border-border/60 pb-1.5">
                      <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                        เครื่องที่ {idx + 1}
                      </span>
                      {editItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeEditItem(idx)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="size-3.5" /> ลบเครื่องนี้
                        </button>
                      )}
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Field label="ประเภทเครื่อง" htmlFor={`edit-machineType-${idx}`} required>
                        <Input
                          id={`edit-machineType-${idx}`}
                          value={it.machineType}
                          onChange={(e) => updateEditItem(idx, 'machineType', e.target.value)}
                          placeholder="เช่น เครื่องซักฝาบน, เครื่องอบผ้า"
                          required
                        />
                      </Field>
                      <Field label="ยี่ห้อ" htmlFor={`edit-brand-${idx}`} required>
                        <Input
                          id={`edit-brand-${idx}`}
                          value={it.brand}
                          onChange={(e) => updateEditItem(idx, 'brand', e.target.value)}
                          placeholder="เช่น LG, Electrolux, Samsung"
                          required
                        />
                      </Field>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Field label="รุ่น (ถ้ามี)" htmlFor={`edit-model-${idx}`}>
                        <Input
                          id={`edit-model-${idx}`}
                          value={it.model}
                          onChange={(e) => updateEditItem(idx, 'model', e.target.value)}
                        />
                      </Field>
                      <Field label="Serial No. (สแกนบาร์โค้ดได้)" htmlFor={`edit-serialNo-${idx}`}>
                        <div className="flex items-center gap-1.5">
                          <Input
                            id={`edit-serialNo-${idx}`}
                            value={it.serialNo}
                            onChange={(e) => updateEditItem(idx, 'serialNo', e.target.value)}
                            placeholder="พิมพ์หรือสแกน S/N"
                            className="font-ticket flex-1"
                          />
                          {it.serialNo && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => updateEditItem(idx, 'serialNo', '')}
                              className="shrink-0 text-muted-foreground hover:text-foreground"
                              title="ล้างรหัส S/N"
                            >
                              <X className="size-4" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => setScanTargetIdx(idx)}
                            className="shrink-0 border-primary/40 text-primary hover:bg-primary/10"
                            title="เปิดกล้องสแกนบาร์โค้ด Serial No."
                          >
                            <ScanBarcode className="size-4" />
                          </Button>
                        </div>
                      </Field>
                    </div>

                    <Field label="อาการเสีย" htmlFor={`edit-symptom-${idx}`} required>
                      <Textarea
                        id={`edit-symptom-${idx}`}
                        value={it.symptom}
                        onChange={(e) => updateEditItem(idx, 'symptom', e.target.value)}
                        rows={2}
                        required
                      />
                    </Field>

                    <Field label="รายละเอียดเพิ่มเติม" htmlFor={`edit-details-${idx}`}>
                      <Input
                        id={`edit-details-${idx}`}
                        value={it.details}
                        onChange={(e) => updateEditItem(idx, 'details', e.target.value)}
                      />
                    </Field>
                  </div>
                ))}
              </div>
            </div>

            <Field label="หมายเหตุใบงาน" htmlFor="note">
              <Input id="note" name="note" defaultValue={job.note || ''} />
            </Field>

            <DialogFooter className="mt-2">
              <Button type="submit" disabled={saving}>
                {saving ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <BarcodeScannerDialog
        open={scanTargetIdx !== null}
        onOpenChange={(v) => {
          if (!v) setScanTargetIdx(null)
        }}
        onDetected={(code) => {
          if (scanTargetIdx !== null) {
            updateEditItem(scanTargetIdx, 'serialNo', code)
            toast.success(`สแกน Serial No. สำเร็จ: ${code}`)
          }
        }}
      />
    </>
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
  const { changeStatus, updateJob } = useAppStore()
  const [closeType, setCloseType] = React.useState<'REPAIRED' | 'NO_FAULT'>('REPAIRED')
  const [warrantyMonths, setWarrantyMonths] = React.useState<number>(3)
  const [inspectionFee, setInspectionFee] = React.useState<string>('0')
  const [closeNote, setCloseNote] = React.useState('')

  React.useEffect(() => {
    if (!open) {
      setCloseType('REPAIRED')
      setWarrantyMonths(3)
      setInspectionFee('0')
      setCloseNote('')
    }
  }, [open])

  const effectiveWarrantyMonths = closeType === 'NO_FAULT' ? 0 : warrantyMonths

  const warrantyExpiresAt = React.useMemo(() => {
    if (effectiveWarrantyMonths <= 0) return null
    const d = new Date()
    d.setMonth(d.getMonth() + effectiveWarrantyMonths)
    return d.toISOString()
  }, [effectiveWarrantyMonths])

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isClosing) return
    setIsClosing(true)
    try {
      const feeNum = closeType === 'NO_FAULT' ? Math.max(0, Number(inspectionFee) || 0) : 0
      const updateRes = await updateJob(job.id, {
        close_type: closeType,
        warranty_months: effectiveWarrantyMonths,
        warranty_expires_at: warrantyExpiresAt,
        inspection_fee: feeNum,
      } as Record<string, unknown>)

      if (!updateRes.ok) {
        toast.error(updateRes.error)
        return
      }

      const summaryNote =
        closeType === 'NO_FAULT'
          ? `ปิดงาน (เครื่องไม่เสีย)${feeNum > 0 ? ` · ค่าตรวจเช็ก ${feeNum.toLocaleString('th-TH')} บาท` : ''}${closeNote.trim() ? ` · ${closeNote.trim()}` : ''}`
          : `ปิดงาน (ซ่อมสำเร็จ) · รับประกัน ${effectiveWarrantyMonths} เดือน${closeNote.trim() ? ` · ${closeNote.trim()}` : ''}`

      const res = await changeStatus(job.id, 'COMPLETED', summaryNote)
      if (!res.ok) {
        toast.error(res.error)
        return
      }

      toast.success(`ปิดใบงาน ${job.jobNo} เรียบร้อยแล้ว`)
      onOpenChange(false)
    } finally {
      setIsClosing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !isClosing && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            ยืนยันปิดงาน <JobNo>{job.jobNo}</JobNo>
          </DialogTitle>
          <DialogDescription>
            เลือกประเภทการปิดงานและระยะเวลารับประกันก่อนเปลี่ยนสถานะเป็น “{STATUS_LABEL.COMPLETED}”
          </DialogDescription>
        </DialogHeader>

        <form className="grid gap-4" onSubmit={handleConfirmComplete}>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCloseType('REPAIRED')}
              className={cn(
                'rounded-xl border p-3 text-left text-xs transition-colors',
                closeType === 'REPAIRED'
                  ? 'border-primary bg-primary/10 font-bold text-primary'
                  : 'border-border bg-muted/30 text-muted-foreground hover:bg-muted',
              )}
            >
              <p className="text-sm">ซ่อมเสร็จ / เปลี่ยนอะไหล่</p>
              <p className="mt-0.5 text-[11px] font-normal">ระบุระยะเวลารับประกันได้</p>
            </button>
            <button
              type="button"
              onClick={() => setCloseType('NO_FAULT')}
              className={cn(
                'rounded-xl border p-3 text-left text-xs transition-colors',
                closeType === 'NO_FAULT'
                  ? 'border-amber-500 bg-amber-50 font-bold text-amber-900'
                  : 'border-border bg-muted/30 text-muted-foreground hover:bg-muted',
              )}
            >
              <p className="text-sm">เครื่องไม่เสีย / ตรวจเช็ก</p>
              <p className="mt-0.5 text-[11px] font-normal">ไม่มีประกัน (0 เดือน)</p>
            </button>
          </div>

          {closeType === 'REPAIRED' ? (
            <Field label="ระยะเวลารับประกันงานซ่อม" htmlFor="warranty-months">
              <select
                id="warranty-months"
                className="native-select"
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(Number(e.target.value))}
              >
                <option value={0}>ไม่มีประกัน (0 เดือน)</option>
                <option value={1}>1 เดือน</option>
                <option value={3}>3 เดือน</option>
                <option value={6}>6 เดือน</option>
                <option value={12}>12 เดือน</option>
              </select>
              {warrantyExpiresAt && (
                <p className="mt-1 text-[11px] text-emerald-700">
                  หมดประกันวันที่{' '}
                  {new Date(warrantyExpiresAt).toLocaleDateString('th-TH', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              )}
            </Field>
          ) : (
            <Field label="ค่าตรวจเช็ก (บาท)" htmlFor="inspection-fee">
              <Input
                id="inspection-fee"
                type="number"
                min={0}
                value={inspectionFee}
                onChange={(e) => setInspectionFee(e.target.value)}
                placeholder="เช่น 300"
              />
            </Field>
          )}

          <Field label="หมายเหตุการปิดงาน (ถ้ามี)" htmlFor="close-note">
            <Textarea
              id="close-note"
              rows={2}
              value={closeNote}
              onChange={(e) => setCloseNote(e.target.value)}
              placeholder="เช่น ทดสอบปั่นแห้งผ่านปกติ ส่งมอบเครื่องแล้ว"
            />
          </Field>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isClosing}
              onClick={() => onOpenChange(false)}
            >
              ยกเลิก
            </Button>
            <Button type="submit" disabled={isClosing}>
              {isClosing ? 'กำลังปิดงาน...' : 'ยืนยันปิดงาน'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CancelJobDialog({
  job,
  open,
  onOpenChange,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { changeStatus } = useAppStore()
  const [reason, setReason] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (!open) {
      setReason('')
      setSubmitting(false)
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>ยกเลิกใบงาน <JobNo>{job.jobNo}</JobNo></DialogTitle>
          <DialogDescription>
            กรุณาระบุเหตุผลการยกเลิกงานซ่อม เพื่อบันทึกไว้ในประวัติการทำงาน
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const trimmed = reason.trim()
            if (!trimmed) return toast.error('กรุณาระบุเหตุผลการยกเลิก')
            setSubmitting(true)
            try {
              const res = await changeStatus(job.id, 'CANCELLED', trimmed)
              if (!res.ok) return toast.error(res.error)
              toast.success(`เปลี่ยนสถานะเป็น “${STATUS_LABEL.CANCELLED}” แล้ว`)
              onOpenChange(false)
            } finally {
              setSubmitting(false)
            }
          }}
        >
          <Field label="เหตุผลการยกเลิก" htmlFor="cancel-reason" required>
            <Textarea
              id="cancel-reason"
              rows={3}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ลูกค้าแจ้งยกเลิกซ่อม / ซื้อเครื่องใหม่แล้ว"
              required
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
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

function IssuePartDialog({
  job,
  open,
  onOpenChange,
}: {
  job: RepairJob
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { inventory, moveStock } = useAppStore()
  const [partId, setPartId] = React.useState('')
  const item = inventory.find((i) => i.id === partId)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เบิกอะไหล่สำหรับ <JobNo>{job.jobNo}</JobNo></DialogTitle>
          <DialogDescription>ระบบจะตัดสต๊อกและผูกรายการกับใบงานนี้ เบิกเกินยอดคงเหลือไม่ได้</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const qty = Number(new FormData(e.currentTarget).get('qty'))
            const res = await moveStock({ partId, type: 'OUT', qty, jobId: job.id })
            if (!res.ok) return toast.error(res.error)
            toast.success(`เบิก ${item?.name} × ${qty} แล้ว คงเหลือ ${res.value.balanceAfter}`)
            setPartId('')
            onOpenChange(false)
          }}
        >
          <Field label="อะไหล่" htmlFor="issue-part">
            <select id="issue-part" className="native-select" value={partId} onChange={(e) => setPartId(e.target.value)} required>
              <option value="">— เลือกอะไหล่ —</option>
              {inventory.map((i) => (
                <option key={i.id} value={i.id} disabled={i.onHand === 0}>
                  {i.code} · {i.name} (คงเหลือ {i.onHand})
                </option>
              ))}
            </select>
          </Field>
          <Field label="จำนวน" htmlFor="issue-qty" hint={item ? `คงเหลือ ${item.onHand} ${item.unit}` : undefined}>
            <Input id="issue-qty" name="qty" type="number" min={1} max={item?.onHand} defaultValue={1} inputMode="numeric" className="h-11" required />
          </Field>
          <DialogFooter>
            <Button type="submit" size="lg" disabled={!partId}>ยืนยันการเบิก</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
