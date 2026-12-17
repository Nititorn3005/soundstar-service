import * as React from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  PhoneCall,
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
  type JobStatus,
  type RepairJob,
} from '@/lib/domain'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/approvals')({
  head: () => ({
    meta: [{ title: 'เสนอเปลี่ยนอะไหล่ / รออนุมัติ · Hatyai Soundstar' }],
  }),
  component: ApprovalsPage,
})

type FilterTab = 'ALL' | 'WAITING_APPROVAL' | 'WAITING_PARTS' | 'OVERDUE' | 'APPROVED'

const REJECT_REASONS = [
  'ราคาสูงเกินไป',
  'รออะไหล่นาน',
  'ลูกค้าเลือกซื้อเครื่องใหม่คุ้มกว่า',
  'ติดต่อลูกค้าไม่ได้ / ยกเลิกการซ่อม',
  'ซ่อมไม่ได้ / ไม่มีอะไหล่ทดแทน',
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

function ApprovalsPage() {
  const { jobs, inventory, changeStatus } = useAppStore()
  const [search, setSearch] = React.useState('')
  const [tab, setTab] = React.useState<FilterTab>('ALL')
  const [copiedId, setCopiedId] = React.useState<string | null>(null)
  const [updatingId, setUpdatingId] = React.useState<string | null>(null)

  // State สำหรับ Popup ถามเหตุผลเมื่อกด "ไม่ซ่อม"
  const [rejectTarget, setRejectTarget] = React.useState<RepairJob | null>(null)
  const [rejectReason, setRejectReason] = React.useState('')
  const [rejectSubmitting, setRejectSubmitting] = React.useState(false)

  // ดึงใบงานที่เกี่ยวกับการเสนอเปลี่ยนอะไหล่ / รออนุมัติ / รออะไหล่
  const targetJobs = React.useMemo(() => {
    return jobs.filter(
      (j) =>
        j.status === 'WAITING_APPROVAL' ||
        j.status === 'WAITING_PARTS' ||
        (j.status === 'IN_PROGRESS' && j.parts.length > 0),
    )
  }, [jobs])

  // คำนวณยอดประเมินคร่าวๆ จากอะไหล่ในใบงาน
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
    const approved = jobs.filter((j) => j.status === 'IN_PROGRESS' && j.parts.length > 0)
    const totalValue = waitingApproval.reduce((s, j) => s + getEstimatedTotal(j), 0)

    return {
      waitingCount: waitingApproval.length,
      waitingPartsCount: waitingParts.length,
      overdueCount: overdue.length,
      approvedCount: approved.length,
      totalValue,
    }
  }, [jobs, getEstimatedTotal])

  const filteredJobs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return targetJobs.filter((j) => {
      if (tab === 'WAITING_APPROVAL' && j.status !== 'WAITING_APPROVAL') return false
      if (tab === 'WAITING_PARTS' && j.status !== 'WAITING_PARTS') return false
      if (tab === 'OVERDUE' && !(j.status === 'WAITING_APPROVAL' && getWaitingDays(j.receivedAt) >= 3))
        return false
      if (tab === 'APPROVED' && !(j.status === 'IN_PROGRESS' && j.parts.length > 0)) return false

      if (!q) return true
      const hay = [j.jobNo, j.customerName, j.phone, j.brand, j.model, j.symptom]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [targetJobs, tab, search])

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

  const handleApprove = async (job: RepairJob) => {
    setUpdatingId(job.id)
    try {
      const res = await changeStatus(job.id, 'IN_PROGRESS', 'ลูกค้าอนุมัติซ่อม')
      if (!res.ok) return toast.error(res.error)
      toast.success(`อัปเดตใบงาน ${job.jobNo} เป็น “${STATUS_LABEL.IN_PROGRESS}” แล้ว`)
    } finally {
      setUpdatingId(null)
    }
  }

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rejectTarget) return
    const trimmed = rejectReason.trim()
    if (!trimmed) {
      toast.error('กรุณาระบุเหตุผลที่ไม่ซ่อม')
      return
    }
    setRejectSubmitting(true)
    try {
      const res = await changeStatus(
        rejectTarget.id,
        'CANCELLED',
        `ลูกค้าไม่ซ่อม: ${trimmed}`,
      )
      if (!res.ok) return toast.error(res.error)
      toast.success(`ยกเลิกใบงาน ${rejectTarget.jobNo} พร้อมบันทึกเหตุผลเรียบร้อยแล้ว`)
      setRejectTarget(null)
      setRejectReason('')
    } finally {
      setRejectSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            REPAIR JOBS / เสนอเปลี่ยนอะไหล่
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

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>รออนุมัติทั้งหมด</span>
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
            <span>ยอดประเมินอะไหล่รวม</span>
            <FileText className="size-4 text-primary" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">฿{fmtMoney(kpi.totalValue)}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">เฉพาะใบงานสถานะรออนุมัติ</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>อนุมัติแล้ว / กำลังซ่อม</span>
            <CheckCircle2 className="size-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold">{kpi.approvedCount} ใบงาน</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">มีรายการเบิกอะไหล่แล้ว</p>
        </div>
      </div>

      {/* Search & Tabs */}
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
                ['ALL', `ทั้งหมด (${targetJobs.length})`],
                ['WAITING_APPROVAL', `รออนุมัติ (${kpi.waitingCount})`],
                ['OVERDUE', `รอเกิน 3 วัน (${kpi.overdueCount})`],
                ['WAITING_PARTS', `รออะไหล่ (${kpi.waitingPartsCount})`],
                ['APPROVED', `อนุมัติแล้ว (${kpi.approvedCount})`],
              ] as Array<[FilterTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  tab === key
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="mt-4 overflow-x-auto">
          {filteredJobs.length === 0 ? (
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
                {filteredJobs.map((job) => {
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
                            <Button
                              asChild
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                            >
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
                              {copiedId === job.id ? (
                                <Check className="mr-1 size-3" />
                              ) : (
                                <Copy className="mr-1 size-3" />
                              )}
                              {copiedId === job.id ? 'คัดลอกแล้ว' : 'LINE'}
                            </Button>
                          </div>

                          {job.status === 'WAITING_APPROVAL' && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                disabled={updatingId === job.id}
                                onClick={() => handleApprove(job)}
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
                                }}
                                className="h-7 px-2 text-[11px]"
                              >
                                <XCircle className="mr-1 size-3" /> ไม่ซ่อม
                              </Button>
                            </div>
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

      {/* Dialog ถามเหตุผลเมื่อกด "ไม่ซ่อม" */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null)
            setRejectReason('')
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              ยืนยันไม่ซ่อม / ยกเลิกใบงาน {rejectTarget ? <JobNo>{rejectTarget.jobNo}</JobNo> : null}
            </DialogTitle>
            <DialogDescription>
              กรุณาเลือกหรือระบุเหตุผลที่ลูกค้าไม่ประสงค์ซ่อม เพื่อบันทึกไว้ในประวัติการทำงานและรายงาน
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={handleConfirmReject}>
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
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setRejectTarget(null)
                  setRejectReason('')
                }}
              >
                ปิด
              </Button>
              <Button type="submit" variant="destructive" disabled={rejectSubmitting}>
                {rejectSubmitting ? 'กำลังบันทึก...' : 'ยืนยันไม่ซ่อม'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
