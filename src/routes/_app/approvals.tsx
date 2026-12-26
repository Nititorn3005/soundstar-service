import * as React from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileText,
  PhoneCall,
  RotateCcw,
  Search,
  Wrench,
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
  STATUS_LABEL,
  URGENCY_LABEL,
  fmtDateTime,
  getFieldVisitStatus,
  type FieldVisitStatus,
  type RepairJob,
} from '@/lib/domain'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/approvals')({
  head: () => ({
    meta: [{ title: 'ศูนย์อนุมัติงาน · Hatyai Soundstar' }],
  }),
  component: ApprovalsPage,
})

type MainTab = 'QUOTE' | 'COMPLETION'
type QuoteFilterTab =
  | 'ALL'
  | 'WAITING_APPROVAL'
  | 'OVERDUE_VISIT'
  | 'LONG_WAIT'
  | 'WAITING_PARTS'
  | 'APPROVED'

type JobApprovalFields = RepairJob & {
  status?: string
  appointmentAt?: string | null
  returnAppointmentAt?: string | null
  return_appointment_at?: string | null
  repairApprovedAt?: string | null
  repair_approved_at?: string | null
  completionRequestedAt?: string | null
  completion_requested_at?: string | null
  returnReason?: string | null
  return_reason?: string | null
  quotedTotal?: number | null
  quoteItems?: Array<{ qty?: number; unitPrice?: number }>
}

interface EstimateBreakdown {
  total: number
  source: 'QUOTE' | 'PARTS_FALLBACK' | 'NONE'
}

const REJECT_REASONS = [
  'ราคาสูงเกินไป',
  'รออะไหล่นาน',
  'ลูกค้าเลือกซื้อเครื่องใหม่คุ้มกว่า',
  'ติดต่อลูกค้าไม่ได้ / ยกเลิกการซ่อม',
  'ซ่อมไม่ได้ / ไม่มีอะไหล่ทดแทน',
]

const REVISION_REASONS = [
  'ลืมกรอกผลการตรวจสอบ / วิธีแก้ไข',
  'ยังไม่บันทึก Serial No. เครื่อง',
  'ยังไม่คืนอะไหล่ที่เหลือกลับสต๊อก',
  'ต้องตรวจสอบอาการรั่ว/ทดสอบเครื่องซ้ำ',
  'ข้อมูลไม่ครบถ้วน กรุณาตรวจสอบอีกครั้ง',
]

function getWaitingDays(iso?: string): number {
  if (!iso) return 0
  const start = new Date(iso).getTime()
  if (Number.isNaN(start)) return 0
  return Math.max(0, Math.floor((Date.now() - start) / (1000 * 60 * 60 * 24)))
}

function fmtMoney(n: number): string {
  return n.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
}

function isPendingReturn(status: unknown): boolean {
  const s = String(status ?? '').trim().toUpperCase()
  return s === 'PENDING_RETURN' || s === 'WAITING_RETURN' || s === 'RETURN_PENDING'
}

function isJobApprovedForRepair(job: RepairJob): boolean {
  const j = job as JobApprovalFields
  return Boolean(j.repairApprovedAt || j.repair_approved_at)
}

function isPendingCompletionApproval(job: RepairJob): boolean {
  if (job.status === 'COMPLETED' || job.status === 'CANCELLED') return false
  const j = job as JobApprovalFields
  if (j.status === 'PENDING_COMPLETION') return true
  return Boolean(j.completionRequestedAt || j.completion_requested_at)
}

function getAppointmentAt(job: RepairJob): string | undefined {
  const j = job as JobApprovalFields
  const raw = j.appointmentAt ?? job.dueDate
  return raw ? String(raw) : undefined
}

function getReturnAppointmentAt(job: RepairJob): string | undefined {
  const j = job as JobApprovalFields
  const raw = j.returnAppointmentAt ?? j.return_appointment_at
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

function ApprovalsPage() {
  const { jobs, inventory, updateJob, changeStatus, profileName, currentUser } = useAppStore()

  const canApprove =
    currentUser?.role === 'ADMIN' ||
    Boolean((currentUser as { canApprove?: boolean; can_approve?: boolean } | null)?.canApprove) ||
    Boolean((currentUser as { canApprove?: boolean; can_approve?: boolean } | null)?.can_approve)

  const [mainTab, setMainTab] = React.useState<MainTab>('QUOTE')
  const [search, setSearch] = React.useState('')
  const [quoteTab, setQuoteTab] = React.useState<QuoteFilterTab>('ALL')
  const [copiedId, setCopiedId] = React.useState<string | null>(null)
  const [updatingId, setUpdatingId] = React.useState<string | null>(null)

  const [rejectTarget, setRejectTarget] = React.useState<RepairJob | null>(null)
  const [rejectReason, setRejectReason] = React.useState('')
  const [rejectAction, setRejectAction] = React.useState<'PENDING_RETURN' | 'CANCELLED'>('PENDING_RETURN')
  const [rejectSubmitting, setRejectSubmitting] = React.useState(false)

  const [revisionTarget, setRevisionTarget] = React.useState<RepairJob | null>(null)
  const [revisionReason, setRevisionReason] = React.useState('')
  const [revisionSubmitting, setRevisionSubmitting] = React.useState(false)

  const getEstimateBreakdown = React.useCallback(
    (job: RepairJob): EstimateBreakdown => {
      const raw = job as JobApprovalFields
      if (typeof raw.quotedTotal === 'number' && raw.quotedTotal > 0) {
        return { total: raw.quotedTotal, source: 'QUOTE' }
      }
      if (Array.isArray(raw.quoteItems) && raw.quoteItems.length > 0) {
        const quoteSum = raw.quoteItems.reduce(
          (sum, row) => sum + (Number(row.qty) || 0) * (Number(row.unitPrice) || 0),
          0,
        )
        if (quoteSum > 0) return { total: quoteSum, source: 'QUOTE' }
      }
      const partsSum = (job.parts ?? []).reduce((sum, p) => {
        const inv = inventory.find((x) => x.id === p.partId)
        const price = Number(
          (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.price ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.sellPrice ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.cost ??
            0,
        )
        return sum + (price > 0 ? price : 0) * p.qty
      }, 0)
      return { total: partsSum, source: partsSum > 0 ? 'PARTS_FALLBACK' : 'NONE' }
    },
    [inventory],
  )

  const quoteJobs = React.useMemo(() => {
    return jobs.filter((j) => {
      if (j.status === 'COMPLETED' || j.status === 'CANCELLED') return false
      if (j.status === 'WAITING_APPROVAL' || j.status === 'WAITING_PARTS') return true
      if (quoteTab === 'APPROVED' && isJobApprovedForRepair(j) && !isPendingReturn(j.status)) {
        return true
      }
      return false
    })
  }, [jobs, quoteTab])

  const completionJobs = React.useMemo(() => {
    return jobs.filter((j) => isPendingCompletionApproval(j))
  }, [jobs])

  const kpi = React.useMemo(() => {
    const waitingApproval = jobs.filter((j) => j.status === 'WAITING_APPROVAL')
    const waitingParts = jobs.filter((j) => j.status === 'WAITING_PARTS')
    const overdueVisit = waitingApproval.filter(
      (j) => getFieldVisitStatus(getAppointmentAt(j), j.status) === 'OVERDUE',
    )
    const longWait = waitingApproval.filter((j) => getWaitingDays(j.receivedAt) >= 3)
    const approved = jobs.filter(
      (j) =>
        isJobApprovedForRepair(j) &&
        j.status !== 'COMPLETED' &&
        j.status !== 'CANCELLED' &&
        !isPendingReturn(j.status),
    )
    const totalValue = waitingApproval.reduce((s, j) => s + getEstimateBreakdown(j).total, 0)

    return {
      waitingCount: waitingApproval.length,
      waitingPartsCount: waitingParts.length,
      overdueVisitCount: overdueVisit.length,
      longWaitCount: longWait.length,
      approvedCount: approved.length,
      completionCount: completionJobs.length,
      totalValue,
    }
  }, [jobs, completionJobs.length, getEstimateBreakdown])

  const filteredQuoteJobs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return quoteJobs
      .filter((j) => {
        if (quoteTab === 'WAITING_APPROVAL' && j.status !== 'WAITING_APPROVAL') return false
        if (quoteTab === 'WAITING_PARTS' && j.status !== 'WAITING_PARTS') return false
        if (
          quoteTab === 'OVERDUE_VISIT' &&
          !(
            j.status === 'WAITING_APPROVAL' &&
            getFieldVisitStatus(getAppointmentAt(j), j.status) === 'OVERDUE'
          )
        ) {
          return false
        }
        if (
          quoteTab === 'LONG_WAIT' &&
          !(j.status === 'WAITING_APPROVAL' && getWaitingDays(j.receivedAt) >= 3)
        ) {
          return false
        }
        if (quoteTab === 'APPROVED' && !isJobApprovedForRepair(j)) return false

        if (!q) return true
        const hay = [j.jobNo, j.customerName, j.phone, j.brand, j.model, j.symptom]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => getWaitingDays(b.receivedAt) - getWaitingDays(a.receivedAt))
  }, [quoteJobs, quoteTab, search])

  const filteredCompletionJobs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return completionJobs
      .filter((j) => {
        if (!q) return true
        const tech = j.technicianId ? profileName(j.technicianId) : ''
        const hay = [j.jobNo, j.customerName, j.phone, j.brand, j.model, j.symptom, tech]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => getWaitingDays(b.receivedAt) - getWaitingDays(a.receivedAt))
  }, [completionJobs, search, profileName])

  const handleCopyLine = async (job: RepairJob) => {
    const parts = job.parts ?? []
    const partsText =
      parts.length > 0
        ? parts.map((p) => {
            const inv = inventory.find((x) => x.id === p.partId)
            return `• ${inv?.name || 'อะไหล่'} x${p.qty} ${inv?.unit || 'ชิ้น'}`
          })
        : ['• รอระบุรายการอะไหล่/ค่าบริการเพิ่มเติม']

    const est = getEstimateBreakdown(job)
    const apptAt = getAppointmentAt(job)
    const returnAt = getReturnAppointmentAt(job)
    const msg = [
      `📄 แจ้งเสนอเปลี่ยนอะไหล่ / ประเมินราคาซ่อม · Hatyai Soundstar`,
      `เลขที่ใบงาน: ${job.jobNo}`,
      `ลูกค้า: ${job.customerName}`,
      `เครื่อง: ${job.brand || ''} ${job.model || ''}`.trim(),
      `อาการ: ${job.symptom}`,
      ...(apptAt ? [`นัดเข้าหน้างาน: ${fmtDateTime(apptAt)}`] : []),
      ...(returnAt ? [`นัดส่งเครื่องคืน: ${fmtDateTime(returnAt)}`] : []),
      ``,
      `รายการอะไหล่ที่เสนอเปลี่ยน:`,
      ...partsText,
      ...(est.total > 0 ? [`💰 ยอดประเมินรวม: ${fmtMoney(est.total)} บาท`] : []),
      ``,
      `รบกวนลูกค้ายืนยันการอนุมัติซ่อม เพื่อดำเนินการเบิกอะไหล่และเข้าซ่อมครับ`,
    ].join('\n')

    try {
      await navigator.clipboard.writeText(msg)
      setCopiedId(job.id)
      toast.success('คัดลอกข้อความส่ง LINE เรียบร้อยแล้ว')
      setTimeout(() => setCopiedId(null), 2500)
    } catch {
      toast.error('ไม่สามารถคัดลอกข้อความได้')
    }
  }

  const handleApproveQuote = async (job: RepairJob) => {
    if (!canApprove) {
      toast.error('เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่อนุมัติงานได้')
      return
    }
    setUpdatingId(job.id)
    try {
      const now = new Date().toISOString()
      const upd = await updateJob(job.id, {
        repairApprovedAt: now,
        repair_approved_at: now,
        returnReason: undefined,
        return_reason: null,
      } as JobApprovalFields)
      if (!upd.ok) return
      const res = await changeStatus(
        job.id,
        'IN_PROGRESS',
        `ลูกค้าอนุมัติซ่อม (บันทึกโดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
      )
      if (!res.ok) return
      toast.success(`อัปเดตใบงาน ${job.jobNo} เป็น “${STATUS_LABEL.IN_PROGRESS}” แล้ว`)
    } finally {
      setUpdatingId(null)
    }
  }

  const handleApproveCompletion = async (job: RepairJob) => {
    if (!canApprove) {
      toast.error('เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่อนุมัติปิดงานได้')
      return
    }
    setUpdatingId(job.id)
    try {
      await updateJob(job.id, {
        completionRequestedAt: null,
        completion_requested_at: null,
      } as JobApprovalFields)
      const res = await changeStatus(
        job.id,
        'COMPLETED',
        `อนุมัติปิดงานโดย ${currentUser?.fullName || 'ผู้อนุมัติ'}`,
      )
      if (!res.ok) return
      toast.success(`อนุมัติปิดงาน ${job.jobNo} สำเร็จแล้ว`)
    } finally {
      setUpdatingId(null)
    }
  }

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canApprove) {
      toast.error('เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่ดำเนินการได้')
      return
    }
    if (!rejectTarget) return
    const trimmed = rejectReason.trim()
    if (!trimmed) return toast.error('กรุณาระบุเหตุผลที่ไม่ซ่อม')
    setRejectSubmitting(true)
    try {
      if (rejectAction === 'PENDING_RETURN') {
        const upd = await updateJob(rejectTarget.id, {
          returnReason: 'NOT_APPROVED',
          return_reason: 'NOT_APPROVED',
        } as JobApprovalFields)
        if (!upd.ok) return
        const res = await changeStatus(
          rejectTarget.id,
          'PENDING_RETURN',
          `ไม่อนุมัติซ่อม — รอส่งเครื่องคืน: ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
        )
        if (!res.ok) return
        toast.success(`ส่งใบงาน ${rejectTarget.jobNo} เข้าคิวรอส่งเครื่องคืน (ไม่อนุมัติซ่อม) แล้ว`)
      } else {
        const res = await changeStatus(
          rejectTarget.id,
          'CANCELLED',
          `ลูกค้าไม่ซ่อม (ยกเลิก): ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
        )
        if (!res.ok) return
        toast.success(`ยกเลิกใบงาน ${rejectTarget.jobNo} พร้อมบันทึกเหตุผลแล้ว`)
      }
      setRejectTarget(null)
      setRejectReason('')
      setRejectAction('PENDING_RETURN')
    } finally {
      setRejectSubmitting(false)
    }
  }

  const handleConfirmRevision = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canApprove) {
      toast.error('เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่ส่งกลับแก้ไขได้')
      return
    }
    if (!revisionTarget) return
    const trimmed = revisionReason.trim()
    if (!trimmed) return toast.error('กรุณาระบุสิ่งที่ต้องการให้ช่างแก้ไข')
    setRevisionSubmitting(true)
    try {
      const upd = await updateJob(revisionTarget.id, {
        completionRequestedAt: null,
        completion_requested_at: null,
      } as JobApprovalFields)
      if (!upd.ok) return
      const res = await changeStatus(
        revisionTarget.id,
        'IN_PROGRESS',
        `⚠️ ส่งกลับแก้ไข: ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
      )
      if (!res.ok) return
      toast.success(`ส่งกลับใบงาน ${revisionTarget.jobNo} ให้ช่างแก้ไขและปิดงานใหม่แล้ว`)
      setRevisionTarget(null)
      setRevisionReason('')
    } finally {
      setRevisionSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            APPROVAL CENTER / ศูนย์อนุมัติงาน
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            เสนอเปลี่ยนอะไหล่ / รออนุมัติ
          </h1>
        </div>
        <Button asChild>
          <Link to="/jobs">
            <Wrench className="mr-1.5 size-4" /> ดูรายการงานซ่อมทั้งหมด
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => {
            setMainTab('QUOTE')
            setQuoteTab('ALL')
          }}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors',
            mainTab === 'QUOTE'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <FileText className="size-4" />
          1. เสนอเปลี่ยนอะไหล่ (ก่อนซ่อม)
          {kpi.waitingCount > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
              {kpi.waitingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMainTab('COMPLETION')}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors',
            mainTab === 'COMPLETION'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <ClipboardCheck className="size-4" />
          2. ตรวจรับ / อนุมัติปิดงาน (รอตรวจรับ)
          {kpi.completionCount > 0 && (
            <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[11px] font-bold text-white">
              {kpi.completionCount}
            </span>
          )}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>รออนุมัติเปลี่ยนอะไหล่</span>
            <Clock className="size-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">{kpi.waitingCount} ใบงาน</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            รออะไหล่ {kpi.waitingPartsCount} ใบงาน (แยกคิว)
          </p>
        </div>

        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/70 p-4 shadow-xs dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
            <span>รอเกิน 3 วัน / เลยกำหนดนัด</span>
            <AlertTriangle className="size-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-900 dark:text-amber-100">
            {kpi.longWaitCount} ใบงาน
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-200/80">
            เลยกำหนดนัดเข้าหน้างาน {kpi.overdueVisitCount} ใบงาน
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>รอตรวจรับ / ปิดงาน</span>
            <ClipboardCheck className="size-4 text-sky-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">{kpi.completionCount} ใบงาน</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">ช่างส่งปิดงานแล้ว</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>ยอดประเมินอะไหล่รวม</span>
            <FileText className="size-4 text-primary" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">฿{fmtMoney(kpi.totalValue)}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">เฉพาะใบงานสถานะรออนุมัติ</p>
        </div>
      </div>

      {mainTab === 'QUOTE' && (
        <Panel>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาเลขใบงาน ชื่อลูกค้า เบอร์โทร รุ่นเครื่อง..."
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', `ทั้งหมด (${quoteJobs.length})`],
                  ['WAITING_APPROVAL', `รออนุมัติ (${kpi.waitingCount})`],
                  ['OVERDUE_VISIT', `เลยกำหนดนัด (${kpi.overdueVisitCount})`],
                  ['LONG_WAIT', `รอเกิน 3 วัน (${kpi.longWaitCount})`],
                  ['WAITING_PARTS', `รออะไหล่ (${kpi.waitingPartsCount})`],
                  ['APPROVED', `อนุมัติแล้ว (${kpi.approvedCount})`],
                ] as Array<[QuoteFilterTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuoteTab(key)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    quoteTab === key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            {filteredQuoteJobs.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="ไม่พบรายการเสนอเปลี่ยนอะไหล่"
                description="ยังไม่มีใบงานในหมวดหมู่นี้ หรือไม่ตรงกับคำค้นหา"
              />
            ) : (
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2.5 pr-3 font-semibold">เลขที่ใบงาน</th>
                    <th className="px-3 py-2.5 font-semibold">ลูกค้า / เบอร์โทร</th>
                    <th className="px-3 py-2.5 font-semibold">รายการอะไหล่ที่เสนอเปลี่ยน</th>
                    <th className="px-3 py-2.5 font-semibold">นัดหมาย</th>
                    <th className="px-3 py-2.5 text-right font-semibold">ยอดประเมิน</th>
                    <th className="px-3 py-2.5 font-semibold">สถานะ / ระยะเวลารอ</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">จัดการด่วน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredQuoteJobs.map((job) => {
                    const days = getWaitingDays(job.receivedAt)
                    const est = getEstimateBreakdown(job)
                    const apptAt = getAppointmentAt(job)
                    const returnAt = getReturnAppointmentAt(job)
                    const visitStatus = getFieldVisitStatus(apptAt, job.status)
                    const isOverdueJob = job.status === 'WAITING_APPROVAL' && days >= 3
                    const parts = job.parts ?? []

                    return (
                      <tr key={job.id} className="align-top hover:bg-muted/30">
                        <td className="py-3 pr-3">
                          <Link
                            to="/jobs/$jobId"
                            params={{ jobId: job.id }}
                            className="font-bold text-primary hover:underline"
                          >
                            <JobNo>{job.jobNo}</JobNo>
                          </Link>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="text-[11px] font-medium">
                              {job.brand} {job.model && job.model !== '-' ? job.model : ''}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                              {URGENCY_LABEL[job.urgency || 'MEDIUM']}
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground">{fmtDateTime(job.receivedAt)}</p>
                        </td>

                        <td className="px-3 py-3">
                          <p className="font-semibold text-foreground">{job.customerName}</p>
                          <a
                            href={`tel:${job.phone}`}
                            className="mt-0.5 inline-flex items-center gap-1 font-ticket text-primary hover:underline"
                          >
                            <PhoneCall className="size-3" /> {job.phone}
                          </a>
                        </td>

                        <td className="px-3 py-3">
                          {parts.length === 0 ? (
                            <span className="text-muted-foreground">
                              ยังไม่เบิก/ระบุอะไหล่ · <span className="italic">{job.symptom}</span>
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {parts.map((p, idx) => {
                                const inv = inventory.find((x) => x.id === p.partId)
                                const inStock = (inv?.onHand ?? 0) > 0
                                return (
                                  <li key={idx} className="flex flex-wrap items-center gap-1.5">
                                    <span>
                                      • {inv?.name || 'อะไหล่'} x{p.qty}
                                    </span>
                                    <span
                                      className={cn(
                                        'rounded px-1.5 py-0.5 text-[10px] font-medium',
                                        inStock
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
                                      )}
                                    >
                                      {inStock ? 'มีของ' : 'ต้องสั่ง'}
                                    </span>
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                        </td>

                        <td className="px-3 py-3 text-[11px]">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                              fieldVisitBadgeClass(visitStatus),
                            )}
                          >
                            {FIELD_VISIT_STATUS_LABEL[visitStatus]}
                          </span>
                          <p className="mt-1 text-foreground">
                            หน้างาน: {apptAt ? fmtDateTime(apptAt) : 'ยังไม่ระบุ'}
                          </p>
                          {returnAt && (
                            <p className="text-[10px] text-muted-foreground">
                              คืนเครื่อง: {fmtDateTime(returnAt)}
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right">
                          <p className="font-semibold">
                            {est.total > 0 ? `฿${fmtMoney(est.total)}` : '—'}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {est.source === 'QUOTE'
                              ? 'ใบเสนอราคา'
                              : est.source === 'PARTS_FALLBACK'
                                ? 'สต๊อกอะไหล่'
                                : 'ยังไม่ระบุราคา'}
                          </p>
                        </td>

                        <td className="px-3 py-3">
                          <StatusBadge status={job.status} />
                          <p
                            className={cn(
                              'mt-1 text-[11px]',
                              isOverdueJob ? 'font-semibold text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {days === 0 ? 'แจ้งวันนี้' : `ผ่านมา ${days} วัน`}
                            {isOverdueJob ? ' (ตามด่วน)' : ''}
                          </p>
                        </td>

                        <td className="py-3 pl-3">
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="flex items-center gap-1">
                              <Button asChild type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px]">
                                <Link to="/jobs/$jobId" params={{ jobId: job.id }}>
                                  <FileText className="mr-1 size-3" /> ใบเสนอราคา
                                </Link>
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleCopyLine(job)}
                                className="h-7 px-2.5 text-[11px] text-[#059b43] hover:bg-emerald-50"
                              >
                                {copiedId === job.id ? <Check className="mr-1 size-3" /> : <Copy className="mr-1 size-3" />}
                                {copiedId === job.id ? 'คัดลอกแล้ว' : 'LINE'}
                              </Button>
                            </div>

                            {job.status === 'WAITING_APPROVAL' && (
                              canApprove ? (
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={updatingId === job.id}
                                    onClick={() => handleApproveQuote(job)}
                                    className="h-7 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700"
                                  >
                                    <CheckCircle2 className="mr-1 size-3" /> อนุมัติ
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    disabled={updatingId === job.id}
                                    onClick={() => {
                                      setRejectTarget(job)
                                      setRejectReason('')
                                      setRejectAction('PENDING_RETURN')
                                    }}
                                    className="h-7 px-2 text-[11px]"
                                  >
                                    <XCircle className="mr-1 size-3" /> ไม่ซ่อม
                                  </Button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-muted-foreground">
                                  รอผู้ดูแลระบบ/ผู้ได้รับอนุญาต
                                </span>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Panel>
      )}

      {mainTab === 'COMPLETION' && (
        <Panel>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาเลขใบงาน ชื่อลูกค้า ช่างผู้ซ่อม รุ่นเครื่อง..."
                className="pl-9"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {canApprove
                ? 'แสดงเฉพาะใบงานที่ช่างกดส่งปิดงานเข้ามาแล้ว'
                : 'เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่อนุมัติปิดงานได้'}
            </p>
          </div>

          <div className="mt-4 overflow-x-auto">
            {filteredCompletionJobs.length === 0 ? (
              <EmptyState
                icon={ClipboardCheck}
                title="ไม่มีงานที่รอตรวจรับปิดงาน"
                description="เมื่อช่างกดส่งปิดงาน ใบงานจะเด้งมาแสดงที่นี่เพื่อรอตรวจรับ"
              />
            ) : (
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2.5 pr-3 font-semibold">เลขที่ใบงาน</th>
                    <th className="px-3 py-2.5 font-semibold">ลูกค้า / ช่างผู้ซ่อม</th>
                    <th className="px-3 py-2.5 font-semibold">อาการ / วิธีแก้ไขล่าสุด</th>
                    <th className="px-3 py-2.5 text-center font-semibold">อะไหล่ที่ใช้</th>
                    <th className="px-3 py-2.5 font-semibold">ระยะเวลา</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">ตรวจรับปิดงาน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCompletionJobs.map((job) => {
                    const days = getWaitingDays(job.receivedAt)
                    const hasNotes = Boolean(job.diagnosis?.trim() || job.resolution?.trim() || job.result?.trim())
                    const partsCount = (job.parts ?? []).length

                    return (
                      <tr key={job.id} className="align-top hover:bg-muted/30">
                        <td className="py-3 pr-3">
                          <Link
                            to="/jobs/$jobId"
                            params={{ jobId: job.id }}
                            className="font-bold text-primary hover:underline"
                          >
                            <JobNo>{job.jobNo}</JobNo>
                          </Link>
                          <p className="mt-0.5 text-[11px] font-medium">
                            {job.brand} {job.model && job.model !== '-' ? job.model : ''}
                          </p>
                          <p className="text-[10px] text-muted-foreground">{fmtDateTime(job.receivedAt)}</p>
                        </td>

                        <td className="px-3 py-3">
                          <p className="font-semibold text-foreground">{job.customerName}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            ช่าง: {job.technicianId ? profileName(job.technicianId) : 'ยังไม่ระบุ'}
                          </p>
                        </td>

                        <td className="max-w-xs px-3 py-3">
                          <p className="text-foreground">อาการ: {job.symptom}</p>
                          {hasNotes ? (
                            <p className="mt-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                              ✓ {job.result || job.resolution || job.diagnosis}
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-amber-600">
                              ⚠️ ช่างยังไม่บันทึกผลการตรวจสอบ/วิธีแก้ไข
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-3 text-center">
                          <span className="font-ticket font-semibold">{partsCount} รายการ</span>
                        </td>

                        <td className="px-3 py-3">
                          <StatusBadge status={job.status} />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {days === 0 ? 'แจ้งวันนี้' : `ผ่านมา ${days} วัน`}
                          </p>
                        </td>

                        <td className="py-3 pl-3">
                          <div className="flex flex-col items-end gap-1.5">
                            {canApprove ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={updatingId === job.id}
                                  onClick={() => handleApproveCompletion(job)}
                                  className="h-7 bg-emerald-600 px-2.5 text-[11px] text-white hover:bg-emerald-700"
                                >
                                  <CheckCircle2 className="mr-1 size-3" /> อนุมัติปิดงาน
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={updatingId === job.id}
                                  onClick={() => {
                                    setRevisionTarget(job)
                                    setRevisionReason('')
                                  }}
                                  className="h-7 border-amber-300 px-2.5 text-[11px] text-amber-800 hover:bg-amber-50"
                                >
                                  <RotateCcw className="mr-1 size-3" /> ส่งกลับแก้ไข
                                </Button>
                              </>
                            ) : (
                              <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-[11px]">
                                <Link to="/jobs/$jobId" params={{ jobId: job.id }}>
                                  ดูรายละเอียด
                                </Link>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Panel>
      )}

      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null)
            setRejectReason('')
            setRejectAction('PENDING_RETURN')
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              ยืนยันไม่ซ่อมใบงาน {rejectTarget ? <JobNo>{rejectTarget.jobNo}</JobNo> : null}
            </DialogTitle>
            <DialogDescription>
              เลือกแนวทางดำเนินการและระบุเหตุผล เพื่อบันทึกไว้ในประวัติการทำงานและรายงาน
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={handleConfirmReject}>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRejectAction('PENDING_RETURN')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  rejectAction === 'PENDING_RETURN'
                    ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-950'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted',
                )}
              >
                ส่งเข้าคิวรอส่งเครื่องคืน
                <span className="mt-0.5 block text-[10px] font-normal">
                  (ไม่อนุมัติซ่อม · แนะนำ)
                </span>
              </button>
              <button
                type="button"
                onClick={() => setRejectAction('CANCELLED')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  rejectAction === 'CANCELLED'
                    ? 'border-destructive bg-destructive/10 font-semibold text-destructive'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted',
                )}
              >
                ยกเลิกใบงานทันที
                <span className="mt-0.5 block text-[10px] font-normal">
                  (ปิดงานเป็นยกเลิก)
                </span>
              </button>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">เลือกเหตุผลด่วน:</p>
              <div className="flex flex-wrap gap-1.5">
                {REJECT_REASONS.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => setRejectReason(tpl)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                      rejectReason === tpl
                        ? 'border-destructive bg-destructive/10 font-semibold text-destructive'
                        : 'border-border bg-muted/50 text-foreground hover:bg-muted',
                    )}
                  >
                    {tpl}
                  </button>
                ))}
              </div>
            </div>
            <Field label="เหตุผลที่ไม่ซ่อม" htmlFor="reject-reason" required>
              <Textarea
                id="reject-reason"
                rows={3}
                autoFocus
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="เช่น ราคาสูงเกินไป ลูกค้าตัดสินใจซื้อเครื่องใหม่..."
                required
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
                ปิด
              </Button>
              <Button type="submit" variant="destructive" disabled={rejectSubmitting}>
                {rejectSubmitting
                  ? 'กำลังบันทึก...'
                  : rejectAction === 'PENDING_RETURN'
                    ? 'ส่งรอส่งเครื่องคืน'
                    : 'ยืนยันยกเลิกใบงาน'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(revisionTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRevisionTarget(null)
            setRevisionReason('')
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              ส่งกลับแก้ไขใบงาน {revisionTarget ? <JobNo>{revisionTarget.jobNo}</JobNo> : null}
            </DialogTitle>
            <DialogDescription>
              ระบุรายละเอียดที่ต้องการให้ช่างแก้ไขหรือกรอกเพิ่มเติม ระบบจะบันทึกไว้ในไทม์ไลน์ใบงานทันที
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={handleConfirmRevision}>
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">เลือกข้อความด่วน:</p>
              <div className="flex flex-wrap gap-1.5">
                {REVISION_REASONS.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => setRevisionReason(tpl)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                      revisionReason === tpl
                        ? 'border-amber-500 bg-amber-50 font-semibold text-amber-900'
                        : 'border-border bg-muted/50 text-foreground hover:bg-muted',
                    )}
                  >
                    {tpl}
                  </button>
                ))}
              </div>
            </div>
            <Field label="สิ่งที่ต้องแก้ไขเพิ่มเติม" htmlFor="revision-reason" required>
              <Textarea
                id="revision-reason"
                rows={3}
                autoFocus
                value={revisionReason}
                onChange={(e) => setRevisionReason(e.target.value)}
                placeholder="เช่น กรุณากรอกผลการตรวจสอบและแนบรูปอะไหล่ที่เปลี่ยน..."
                required
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setRevisionTarget(null)}>
                ปิด
              </Button>
              <Button type="submit" disabled={revisionSubmitting} className="bg-amber-600 text-white hover:bg-amber-700">
                {revisionSubmitting ? 'กำลังบันทึก...' : 'ส่งกลับแก้ไข'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
