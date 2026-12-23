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
  STATUS_LABEL,
  fmtDateTime,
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
type QuoteFilterTab = 'ALL' | 'WAITING_APPROVAL' | 'WAITING_PARTS' | 'OVERDUE' | 'APPROVED'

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

function isJobApprovedForRepair(job: RepairJob): boolean {
  const j = job as RepairJob & { repairApprovedAt?: string; repair_approved_at?: string }
  return Boolean(j.repairApprovedAt || j.repair_approved_at)
}

function isRepairCompleted(job: RepairJob): boolean {
  const j = job as RepairJob & {
    repairCompletedAt?: string
    repair_completed_at?: string
    readyForApproval?: boolean
    ready_for_approval?: boolean
    itemResults?: Array<{ result?: string }>
  }

  if (
    Boolean(
      j.repairCompletedAt ||
        j.repair_completed_at ||
        j.readyForApproval ||
        j.ready_for_approval,
    )
  ) {
    return true
  }

  const text = [
    job.result,
    ...(Array.isArray(j.itemResults) ? j.itemResults.map((x) => x?.result) : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return (
    text.includes('ซ่อมสำเร็จ') ||
    text.includes('ใช้งานได้ปกติ') ||
    text.includes('เปลี่ยนอะไหล่แล้ว')
  )
}

function ApprovalsPage() {
  const { jobs, inventory, updateJob, changeStatus, profileName, currentUser } = useAppStore()

  // เฉพาะผู้ดูแลระบบ (ADMIN) หรือผู้ที่ผู้ดูแลระบบอนุญาต (can_approve) เท่านั้นที่อนุมัติงานได้
  const canApprove =
    currentUser?.role === 'ADMIN' ||
    Boolean((currentUser as { canApprove?: boolean; can_approve?: boolean } | null)?.canApprove) ||
    Boolean((currentUser as { canApprove?: boolean; can_approve?: boolean } | null)?.can_approve)

  const [mainTab, setMainTab] = React.useState<MainTab>('QUOTE')
  const [search, setSearch] = React.useState('')
  const [quoteTab, setQuoteTab] = React.useState<QuoteFilterTab>('ALL')
  const [copiedId, setCopiedId] = React.useState<string | null>(null)
  const [updatingId, setUpdatingId] = React.useState<string | null>(null)

  // State สำหรับ Popup ถามเหตุผลเมื่อกด "ไม่ซ่อม" (แท็บ Quote)
  const [rejectTarget, setRejectTarget] = React.useState<RepairJob | null>(null)
  const [rejectReason, setRejectReason] = React.useState('')
  const [rejectAction, setRejectAction] = React.useState<'PENDING_RETURN' | 'CANCELLED'>('PENDING_RETURN')
  const [rejectSubmitting, setRejectSubmitting] = React.useState(false)

  // State สำหรับ Popup ส่งกลับแก้ไข (แท็บ Completion)
  const [revisionTarget, setRevisionTarget] = React.useState<RepairJob | null>(null)
  const [revisionReason, setRevisionReason] = React.useState('')
  const [revisionSubmitting, setRevisionSubmitting] = React.useState(false)

  // ใบงานสำหรับแท็บ 1: เสนอเปลี่ยนอะไหล่ / รออนุมัติ (ไม่ดึง IN_PROGRESS หรือ PENDING_RETURN มาปน)
  const quoteJobs = React.useMemo(() => {
    return jobs.filter(
      (j) =>
        j.status === 'WAITING_APPROVAL' ||
        j.status === 'WAITING_PARTS' ||
        (quoteTab === 'APPROVED' && isJobApprovedForRepair(j) && j.status !== 'PENDING_RETURN'),
    )
  }, [jobs, quoteTab])

  // ใบงานสำหรับแท็บ 2: รออนุมัติปิดงาน (เฉพาะงานที่ช่างบันทึกว่าซ่อมสำเร็จแล้ว และยังไม่ปิด/ยกเลิก)
  const completionJobs = React.useMemo(() => {
    return jobs.filter(
      (j) =>
        j.status !== 'COMPLETED' &&
        j.status !== 'CANCELLED' &&
        isRepairCompleted(j),
    )
  }, [jobs])

  const getEstimatedTotal = React.useCallback(
    (job: RepairJob) => {
      return job.parts.reduce((sum, p) => {
        const inv = inventory.find((x) => x.id === p.partId)
        const price = Number(
          (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.price ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.sellPrice ??
            (inv as { price?: number; sellPrice?: number; cost?: number } | undefined)?.cost ??
            0,
        )
        return sum + price * p.qty
      }, 0)
    },
    [inventory],
  )

  const kpi = React.useMemo(() => {
    const waitingApproval = jobs.filter((j) => j.status === 'WAITING_APPROVAL')
    const waitingParts = jobs.filter((j) => j.status === 'WAITING_PARTS')
    const overdue = waitingApproval.filter((j) => getWaitingDays(j.receivedAt) >= 3)
    const approved = jobs.filter((j) => isJobApprovedForRepair(j))
    const totalValue = waitingApproval.reduce((s, j) => s + getEstimatedTotal(j), 0)

    return {
      waitingCount: waitingApproval.length,
      waitingPartsCount: waitingParts.length,
      overdueCount: overdue.length,
      approvedCount: approved.length,
      completionCount: completionJobs.length,
      totalValue,
    }
  }, [jobs, completionJobs.length, getEstimatedTotal])

  const filteredQuoteJobs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return quoteJobs.filter((j) => {
      if (quoteTab === 'WAITING_APPROVAL' && j.status !== 'WAITING_APPROVAL') return false
      if (quoteTab === 'WAITING_PARTS' && j.status !== 'WAITING_PARTS') return false
      if (quoteTab === 'OVERDUE' && !(j.status === 'WAITING_APPROVAL' && getWaitingDays(j.receivedAt) >= 3))
        return false
      if (quoteTab === 'APPROVED' && !isJobApprovedForRepair(j)) return false

      if (!q) return true
      const hay = [j.jobNo, j.customerName, j.phone, j.brand, j.model, j.symptom]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [quoteJobs, quoteTab, search])

  const filteredCompletionJobs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return completionJobs.filter((j) => {
      if (!q) return true
      const tech = j.technicianId ? profileName(j.technicianId) : ''
      const hay = [j.jobNo, j.customerName, j.phone, j.brand, j.model, j.symptom, tech]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [completionJobs, search, profileName])

  const handleCopyLine = async (job: RepairJob) => {
    const partsText =
      job.parts.length > 0
        ? job.parts.map((p) => {
            const inv = inventory.find((x) => x.id === p.partId)
            return `• ${inv?.name || 'อะไหล่'} x${p.qty} ${inv?.unit || 'ชิ้น'}`
          })
        : ['• รอระบุรายการอะไหล่/ค่าบริการเพิ่มเติม']

    const est = getEstimatedTotal(job)
    const msg = [
      `📄 แจ้งเสนอเปลี่ยนอะไหล่ / ประเมินราคาซ่อม · Hatyai Soundstar`,
      `เลขที่ใบงาน: ${job.jobNo}`,
      `ลูกค้า: ${job.customerName}`,
      `เครื่อง: ${job.brand || ''} ${job.model || ''}`.trim(),
      `อาการ: ${job.symptom}`,
      ``,
      `รายการอะไหล่ที่เสนอเปลี่ยน:`,
      ...partsText,
      ...(est > 0 ? [`💰 ยอดประเมินอะไหล่รวม: ${fmtMoney(est)} บาท (ยังไม่รวมค่าบริการหากมี)`] : []),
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
      await updateJob(job.id, {
        repairApprovedAt: now,
        repair_approved_at: now,
        returnReason: undefined,
        return_reason: null,
      } as Partial<RepairJob>)
      const res = await changeStatus(
        job.id,
        'IN_PROGRESS',
        `ลูกค้าอนุมัติซ่อม (บันทึกโดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
      )
      if (!res.ok) return toast.error(res.error || 'ไม่สามารถอัปเดตสถานะได้')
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
    if (!isRepairCompleted(job)) {
      toast.error('ใบงานนี้ยังไม่ผ่านเกณฑ์ซ่อมสำเร็จ ไม่สามารถอนุมัติปิดงานได้')
      return
    }
    setUpdatingId(job.id)
    try {
      const res = await changeStatus(
        job.id,
        'COMPLETED',
        `อนุมัติปิดงานโดย ${currentUser?.fullName || 'ผู้อนุมัติ'}`,
      )
      if (!res.ok) return toast.error(res.error || 'ไม่สามารถอนุมัติปิดงานได้')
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
        await updateJob(rejectTarget.id, {
          returnReason: 'NOT_APPROVED',
          return_reason: 'NOT_APPROVED',
        } as Partial<RepairJob>)
        const res = await changeStatus(
          rejectTarget.id,
          'PENDING_RETURN',
          `ไม่อนุมัติซ่อม — รอส่งเครื่องคืน: ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
        )
        if (!res.ok) return toast.error(res.error || 'ไม่สามารถเปลี่ยนสถานะเป็นรอส่งเครื่องคืนได้')
        toast.success(`ส่งใบงาน ${rejectTarget.jobNo} เข้าคิวรอส่งเครื่องคืน (ไม่อนุมัติซ่อม) แล้ว`)
      } else {
        const res = await changeStatus(
          rejectTarget.id,
          'CANCELLED',
          `ลูกค้าไม่ซ่อม (ยกเลิก): ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
        )
        if (!res.ok) return toast.error(res.error || 'ไม่สามารถยกเลิกใบงานได้')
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
      const res = await changeStatus(
        revisionTarget.id,
        'IN_PROGRESS',
        `⚠️ ส่งกลับแก้ไข: ${trimmed} (โดย ${currentUser?.fullName || 'ผู้อนุมัติ'})`,
      )
      if (!res.ok) return toast.error(res.error || 'ไม่สามารถส่งกลับแก้ไขได้')
      toast.success(`บันทึกหมายเหตุส่งกลับแก้ไขให้ช่างในใบงาน ${revisionTarget.jobNo} แล้ว`)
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

      {/* แท็บหลัก 2 ประเภท */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setMainTab('QUOTE')}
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
          2. ตรวจรับ / อนุมัติปิดงาน (ซ่อมสำเร็จแล้ว)
          {kpi.completionCount > 0 && (
            <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[11px] font-bold text-white">
              {kpi.completionCount}
            </span>
          )}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>รออนุมัติเปลี่ยนอะไหล่</span>
            <Clock className="size-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">{kpi.waitingCount} ใบงาน</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            รออะไหล่ {kpi.waitingPartsCount} ใบงาน
          </p>
        </div>

        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/70 p-4 shadow-xs dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
            <span>รอเกิน 3 วัน (ตามด่วน)</span>
            <AlertTriangle className="size-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-900 dark:text-amber-100">
            {kpi.overdueCount} ใบงาน
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-200/80">
            รอลูกค้าตอบกลับ
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>รอตรวจรับ / ปิดงาน</span>
            <ClipboardCheck className="size-4 text-sky-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">{kpi.completionCount} ใบงาน</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">บันทึกผลซ่อมสำเร็จแล้ว</p>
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

      {/* เนื้อหาแท็บ 1: เสนอเปลี่ยนอะไหล่ */}
      {mainTab === 'QUOTE' && (
        <Panel>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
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
                  ['OVERDUE', `รอเกิน 3 วัน (${kpi.overdueCount})`],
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
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2.5 pr-3 font-semibold">เลขที่ใบงาน</th>
                    <th className="py-2.5 px-3 font-semibold">ลูกค้า / เบอร์โทร</th>
                    <th className="py-2.5 px-3 font-semibold">รายการอะไหล่ที่เสนอเปลี่ยน</th>
                    <th className="py-2.5 px-3 text-right font-semibold">ยอดประเมิน</th>
                    <th className="py-2.5 px-3 font-semibold">สถานะ / ระยะเวลารอ</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">จัดการด่วน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredQuoteJobs.map((job) => {
                    const days = getWaitingDays(job.receivedAt)
                    const est = getEstimatedTotal(job)
                    const isOverdue = job.status === 'WAITING_APPROVAL' && days >= 3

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

                        <td className="py-3 px-3">
                          <p className="font-semibold text-foreground">{job.customerName}</p>
                          <a
                            href={`tel:${job.phone}`}
                            className="mt-0.5 inline-flex items-center gap-1 font-ticket text-primary hover:underline"
                          >
                            <PhoneCall className="size-3" /> {job.phone}
                          </a>
                        </td>

                        <td className="py-3 px-3">
                          {job.parts.length === 0 ? (
                            <span className="text-muted-foreground">
                              ยังไม่เบิก/ระบุอะไหล่ · <span className="italic">{job.symptom}</span>
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {job.parts.map((p, idx) => {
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

                        <td className="py-3 px-3 text-right font-semibold">
                          {est > 0 ? `฿${fmtMoney(est)}` : '—'}
                        </td>

                        <td className="py-3 px-3">
                          <StatusBadge status={job.status} />
                          <p
                            className={cn(
                              'mt-1 text-[11px]',
                              isOverdue ? 'font-semibold text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {days === 0 ? 'แจ้งวันนี้' : `ผ่านมา ${days} วัน`}
                            {isOverdue ? ' (ตามด่วน)' : ''}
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

      {/* เนื้อหาแท็บ 2: ตรวจรับ / อนุมัติปิดงาน */}
      {mainTab === 'COMPLETION' && (
        <Panel>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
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
                ? 'แสดงเฉพาะใบงานที่ช่างบันทึกว่าซ่อมสำเร็จแล้ว'
                : 'เฉพาะผู้ดูแลระบบหรือผู้ที่ได้รับอนุญาตเท่านั้นที่อนุมัติปิดงานได้'}
            </p>
          </div>

          <div className="mt-4 overflow-x-auto">
            {filteredCompletionJobs.length === 0 ? (
              <EmptyState
                icon={ClipboardCheck}
                title="ไม่มีงานที่รอตรวจรับปิดงาน"
                description="เฉพาะใบงานที่ช่างบันทึกผลว่าซ่อมสำเร็จแล้วเท่านั้นจึงจะแสดงที่นี่"
              />
            ) : (
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2.5 pr-3 font-semibold">เลขที่ใบงาน</th>
                    <th className="py-2.5 px-3 font-semibold">ลูกค้า / ช่างผู้ซ่อม</th>
                    <th className="py-2.5 px-3 font-semibold">อาการ / วิธีแก้ไขล่าสุด</th>
                    <th className="py-2.5 px-3 text-center font-semibold">อะไหล่ที่ใช้</th>
                    <th className="py-2.5 px-3 font-semibold">ระยะเวลา</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">ตรวจรับปิดงาน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCompletionJobs.map((job) => {
                    const days = getWaitingDays(job.receivedAt)
                    const hasNotes = Boolean(job.diagnosis?.trim() || job.resolution?.trim() || job.result?.trim())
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

                        <td className="py-3 px-3">
                          <p className="font-semibold text-foreground">{job.customerName}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            ช่าง: {job.technicianId ? profileName(job.technicianId) : 'ยังไม่ระบุ'}
                          </p>
                        </td>

                        <td className="py-3 px-3 max-w-xs">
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

                        <td className="py-3 px-3 text-center">
                          <span className="font-ticket font-semibold">{job.parts.length} รายการ</span>
                        </td>

                        <td className="py-3 px-3">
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
                                  disabled={updatingId === job.id || !isRepairCompleted(job)}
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

      {/* Dialog ถามเหตุผลเมื่อกด "ไม่ซ่อม" */}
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

      {/* Dialog ส่งกลับแก้ไข (Completion Approval) */}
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
