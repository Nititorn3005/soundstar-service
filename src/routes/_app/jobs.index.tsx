import * as React from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Layers,
  Package,
  PlusCircle,
  ScanBarcode,
  Search,
  SearchX,
  Truck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState, JobNo, PageHeader, StatusBadge } from '@/components/app/shell'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  STATUS_LABEL,
  STATUS_ORDER,
  URGENCY_LABEL,
  fmtDateTime,
  isOverdue,
  type JobStatus,
  type RepairJob,
} from '@/lib/domain'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/jobs/')({
  head: () => ({ meta: [{ title: 'รายการงานซ่อม · Hatyai Soundstar' }] }),
  component: JobsList,
})

type WarrantyStatusChoice = 'AUTO' | 'IN_WARRANTY' | 'OUT_OF_WARRANTY' | 'UNSPECIFIED'
type QuickFilterKey = 'ALL' | 'TECH_BACKLOG' | 'WAITING' | 'PENDING_RETURN'
type ReturnSubBadgeKind = 'REPAIR_DONE' | 'NOT_APPROVED'

interface SymptomTag {
  label: string
  tone: 'warn' | 'info' | 'muted'
}

interface SymptomDisplay {
  mainSymptom: string
  tags: SymptomTag[]
  fullText: string
}

const TAG_TONE_CLASS: Record<SymptomTag['tone'], string> = {
  warn: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200',
  info: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700/70 dark:bg-sky-950/60 dark:text-sky-200',
  muted: 'border-border bg-muted/70 text-muted-foreground',
}

function isPendingReturnStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toUpperCase()
  return s === 'PENDING_RETURN' || s === 'WAITING_RETURN' || s === 'RETURN_PENDING'
}

function isWaitingStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toUpperCase()
  return (
    s === 'WAITING_PARTS' ||
    s === 'PENDING_APPROVAL' ||
    s === 'WAITING_APPROVAL' ||
    s === 'QUOTING'
  )
}

function isClosedStatus(status: unknown): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED'
}

function getReturnSubBadge(job: RepairJob): {
  kind: ReturnSubBadgeKind
  label: string
  className: string
} | null {
  if (!isPendingReturnStatus(job.status)) return null

  const directReason = String(
    (job as RepairJob & { returnReason?: unknown; return_reason?: unknown }).returnReason ??
      (job as RepairJob & { return_reason?: unknown }).return_reason ??
      '',
  )
    .trim()
    .toUpperCase()

  if (directReason === 'NOT_APPROVED' || directReason === 'REJECTED') {
    return {
      kind: 'NOT_APPROVED',
      label: 'ไม่อนุมัติซ่อมรอคืน',
      className: 'border-rose-300 bg-rose-50 text-rose-800',
    }
  }
  if (directReason === 'REPAIR_DONE' || directReason === 'COMPLETED') {
    return {
      kind: 'REPAIR_DONE',
      label: 'ซ่อมเสร็จรอคืน',
      className: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    }
  }

  const latestHistoryText = Array.isArray(job.history)
    ? [...job.history]
        .reverse()
        .slice(0, 3)
        .map((h) => `${h.note ?? ''} ${(h as { reason?: string }).reason ?? ''}`)
        .join(' ')
    : ''
  const combined = `${latestHistoryText} ${job.note ?? ''}`

  if (/ไม่อนุมัติ|ไม่ซ่อม|ปฏิเสธ/i.test(combined)) {
    return {
      kind: 'NOT_APPROVED',
      label: 'ไม่อนุมัติซ่อมรอคืน',
      className: 'border-rose-300 bg-rose-50 text-rose-800',
    }
  }

  return {
    kind: 'REPAIR_DONE',
    label: 'ซ่อมเสร็จรอคืน',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  }
}

function getReturnWaitDays(job: RepairJob): number {
  if (!isPendingReturnStatus(job.status)) return 0
  let sinceMs = Number.NaN
  if (Array.isArray(job.history)) {
    const entry = [...job.history].reverse().find((h) => isPendingReturnStatus(h.to))
    if (entry?.at) sinceMs = new Date(entry.at).getTime()
  }
  if (Number.isNaN(sinceMs)) {
    const updated = (job as RepairJob & { updatedAt?: string }).updatedAt
    sinceMs = new Date(updated || job.receivedAt).getTime()
  }
  if (Number.isNaN(sinceMs)) return 0
  return Math.max(0, Math.floor((Date.now() - sinceMs) / (1000 * 60 * 60 * 24)))
}

function normalizeWarrantyChoice(v: unknown): WarrantyStatusChoice | undefined {
  const s = String(v ?? '').trim().toUpperCase()
  if (
    s === 'AUTO' ||
    s === 'IN_WARRANTY' ||
    s === 'OUT_OF_WARRANTY' ||
    s === 'UNSPECIFIED'
  ) {
    return s
  }
  return undefined
}

function getWarrantyChoice(job: RepairJob): WarrantyStatusChoice | undefined {
  const direct = normalizeWarrantyChoice(
    (job as RepairJob & { warrantyStatus?: unknown; warranty_status?: unknown }).warrantyStatus ??
      (job as RepairJob & { warranty_status?: unknown }).warranty_status,
  )
  if (direct) return direct

  const rawItems = (job as RepairJob & { items?: Array<Record<string, unknown>> }).items
  if (Array.isArray(rawItems)) {
    for (const it of rawItems) {
      const val = normalizeWarrantyChoice(it.warrantyStatus ?? it.warranty_status)
      if (val && val !== 'AUTO') return val
    }
    for (const it of rawItems) {
      const val = normalizeWarrantyChoice(it.warrantyStatus ?? it.warranty_status)
      if (val) return val
    }
  }
  return undefined
}

function getStaleDays(job: RepairJob): number {
  if (isClosedStatus(job.status) || isPendingReturnStatus(job.status)) return 0
  const received = new Date(job.receivedAt).getTime()
  if (Number.isNaN(received)) return 0
  const diffDays = Math.floor((Date.now() - received) / (1000 * 60 * 60 * 24))
  return diffDays >= 2 ? diffDays : 0
}

function getElapsedBadge(job: RepairJob): {
  label: string
  tone: 'normal' | 'warn' | 'danger' | 'done' | 'return'
} {
  if (isPendingReturnStatus(job.status)) {
    const waitDays = getReturnWaitDays(job)
    return {
      label: waitDays === 0 ? 'รอคืนวันนี้' : `รอส่งคืน ${waitDays} วัน`,
      tone: waitDays >= 5 ? 'danger' : waitDays >= 3 ? 'warn' : 'return',
    }
  }

  const startMs = new Date(job.receivedAt).getTime()
  if (Number.isNaN(startMs)) return { label: 'แจ้งวันนี้', tone: 'normal' }

  const closed = isClosedStatus(job.status)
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
      label: diffDays === 0 ? 'ซ่อมเสร็จในวัน' : `ซ่อมเสร็จใน ${diffDays} วัน`,
      tone: 'done',
    }
  }
  if (job.status === 'CANCELLED') {
    return {
      label: diffDays === 0 ? 'ยกเลิกในวัน' : `ยกเลิกหลังแจ้ง ${diffDays} วัน`,
      tone: 'normal',
    }
  }
  return {
    label: diffDays === 0 ? 'แจ้งวันนี้' : `ผ่านมาแล้ว ${diffDays} วัน`,
    tone: diffDays >= 7 ? 'danger' : diffDays >= 3 ? 'warn' : 'normal',
  }
}

function isJobOverdue(job: RepairJob): boolean {
  if (isPendingReturnStatus(job.status)) return false
  const due = (job as RepairJob & { dueDate?: string }).dueDate ?? job.appointmentAt
  return isOverdue(due, job.status)
}

function isAttentionNeeded(job: RepairJob): boolean {
  if (isPendingReturnStatus(job.status)) return false
  return isJobOverdue(job) || getStaleDays(job) >= 2
}

function formatMachineTitle(job: RepairJob): string {
  const brand = job.brand?.trim() || ''
  const model = job.model && job.model.trim() !== '-' ? job.model.trim() : ''
  const type = job.applianceType?.trim() || ''
  const main = [brand, model].filter(Boolean).join(' ')
  if (main && type) return `${main} (${type})`
  return main || type || '—'
}

function formatSymptomDisplay(job: RepairJob, serials: string[]): SymptomDisplay {
  const raw = (job.symptom || '').trim()
  const note = (job.note || '').trim()
  const tags: SymptomTag[] = []

  if (/น้ำท่วม/i.test(raw) || /น้ำท่วม/i.test(note)) {
    tags.push({ label: 'น้ำท่วม', tone: 'warn' })
  }
  if (/เคยซ่อม/i.test(raw) || /เคยซ่อม/i.test(note)) {
    tags.push({ label: 'เคยซ่อมแล้ว', tone: 'info' })
  }

  const warrantyChoice = getWarrantyChoice(job)
  if (warrantyChoice === 'IN_WARRANTY') {
    tags.push({ label: 'อยู่ในประกัน', tone: 'info' })
  } else if (warrantyChoice === 'OUT_OF_WARRANTY') {
    tags.push({ label: 'นอกประกัน', tone: 'muted' })
  } else {
    if (/อยู่ในประกัน|มีประกัน/i.test(raw)) {
      tags.push({ label: 'อยู่ในประกัน', tone: 'info' })
    }
    if (/เกินประกัน|นอกประกัน/i.test(raw)) {
      tags.push({ label: 'นอกประกัน', tone: 'muted' })
    }
  }

  if (/กล่องหยอดเหรียญ|หยอดเหรียญ/i.test(raw)) {
    tags.push({ label: 'กล่องหยอดเหรียญ', tone: 'muted' })
  }

  const mainSymptom =
    raw
      .replace(/^อาการ\s*/i, '')
      .replace(
        /(เป็นเครื่องน้ำท่วม|เครื่องน้ำท่วม|เคยซ่อมแล้วค่ะ|เคยซ่อมแล้ว|สินค้าอยู่ในประกัน|มีประกัน|เกินประกัน|นอกประกัน)/gi,
        '',
      )
      .replace(/\s{2,}/g, ' ')
      .trim() || raw || '—'

  const warrantyLabel =
    warrantyChoice === 'IN_WARRANTY'
      ? 'สถานะประกัน: อยู่ในประกัน'
      : warrantyChoice === 'OUT_OF_WARRANTY'
        ? 'สถานะประกัน: นอกประกัน'
        : ''

  const fullText = [
    formatMachineTitle(job),
    serials.length > 0 ? `S/N: ${serials.join(', ')}` : '',
    warrantyLabel,
    raw,
    note ? `หมายเหตุ: ${note}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return { mainSymptom, tags, fullText }
}

function getAllSerials(job: RepairJob): string[] {
  const serials = new Set<string>()
  if (job.serialNo && job.serialNo.trim() && job.serialNo.trim() !== '-') {
    serials.add(job.serialNo.trim())
  }
  const rawItems = (job as RepairJob & { items?: Array<Record<string, unknown>> }).items
  if (Array.isArray(rawItems)) {
    for (const it of rawItems) {
      const sn = String(it.serialNo ?? it.serialNumber ?? '').trim()
      if (sn && sn !== '-') serials.add(sn)
    }
  }
  return Array.from(serials)
}

function getSearchableText(job: RepairJob): string {
  const warrantyChoice = getWarrantyChoice(job)
  const returnSub = getReturnSubBadge(job)
  const parts: string[] = [
    job.jobNo,
    job.customerName,
    job.phone,
    job.contactName || '',
    job.applianceType,
    job.brand,
    job.model,
    job.serialNo || '',
    job.symptom,
    job.note || '',
    warrantyChoice === 'IN_WARRANTY' ? 'อยู่ในประกัน' : '',
    warrantyChoice === 'OUT_OF_WARRANTY' ? 'นอกประกัน เกินประกัน' : '',
    isPendingReturnStatus(job.status) ? 'รอส่งเครื่องคืน รอคืน' : '',
    returnSub?.label || '',
  ]
  const rawItems = (job as RepairJob & { items?: Array<Record<string, unknown>> }).items
  if (Array.isArray(rawItems)) {
    for (const it of rawItems) {
      parts.push(
        String(it.machineType ?? it.applianceType ?? ''),
        String(it.brand ?? ''),
        String(it.model ?? ''),
        String(it.serialNo ?? it.serialNumber ?? ''),
        String(it.symptom ?? ''),
      )
    }
  }
  return parts.filter(Boolean).join(' ').toLowerCase()
}

/* ==================== Modal สแกนบาร์โค้ดผ่านกล้อง / ปืนยิงบาร์โค้ด ==================== */
function BarcodeSearchDialog({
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
    let cancelled = false

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setErrorMsg('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง สามารถใช้ปืนยิงบาร์โค้ดสแกนใส่ช่องด้านล่างได้ทันที')
          return
        }

        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }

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
            const found = barcodes.find((b) => b.rawValue && b.rawValue.trim())
            if (found?.rawValue) {
              const value = found.rawValue.trim()
              if (timer) window.clearInterval(timer)
              stream?.getTracks().forEach((t) => t.stop())
              onDetected(value)
              onOpenChange(false)
            }
          } catch {
            // ข้ามเฟรมที่อ่านไม่สำเร็จ
          }
        }, 300)
      } catch {
        if (!cancelled) {
          setErrorMsg('ไม่สามารถเข้าถึงกล้องได้ (กรุณาอนุญาตสิทธิ์กล้อง หรือใช้ปืนยิงบาร์โค้ดในช่องด้านล่าง)')
        }
      }
    }

    startCamera()

    return () => {
      cancelled = true
      if (timer) window.clearInterval(timer)
      if (stream) stream.getTracks().forEach((t) => t.stop())
    }
  }, [open, onDetected, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanBarcode className="size-5 text-primary" /> สแกนบาร์โค้ดค้นหาใบงาน
          </DialogTitle>
          <DialogDescription>
            ส่องกล้องไปที่บาร์โค้ด Serial No. ข้างเครื่อง หรือเลขที่ใบงาน เพื่อค้นหาประวัติซ่อมทันที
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
              const val = manualCode.trim()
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
              ค้นหา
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

function ElapsedPill({ elapsed }: { elapsed: ReturnType<typeof getElapsedBadge> }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold',
        elapsed.tone === 'danger' && 'bg-destructive/15 text-destructive',
        elapsed.tone === 'warn' && 'bg-amber-100 text-amber-800',
        elapsed.tone === 'done' && 'bg-emerald-100 text-emerald-800',
        elapsed.tone === 'return' && 'bg-indigo-100 text-indigo-800',
        elapsed.tone === 'normal' && 'bg-secondary text-secondary-foreground',
      )}
    >
      <Clock className="size-2.5" /> {elapsed.label}
    </span>
  )
}

function StatusWithSubBadge({ job }: { job: RepairJob }) {
  const returnSub = getReturnSubBadge(job)
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge status={job.status} />
      {returnSub && (
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-tight',
            returnSub.className,
          )}
        >
          {returnSub.kind === 'REPAIR_DONE' ? (
            <CheckCircle2 className="size-2.5" />
          ) : (
            <XCircle className="size-2.5" />
          )}
          {returnSub.label}
        </span>
      )}
    </div>
  )
}

function JobsList() {
  const navigate = useNavigate()
  const { jobs: allJobs, currentUser, profileName } = useAppStore()
  const [q, setQ] = React.useState('')
  const [status, setStatus] = React.useState<JobStatus | ''>('')
  const [quickFilter, setQuickFilter] = React.useState<QuickFilterKey>('ALL')
  const [onlyAttention, setOnlyAttention] = React.useState(false)
  const [scannerOpen, setScannerOpen] = React.useState(false)

  const isTech = currentUser?.role === 'TECH'
  const jobs = isTech ? allJobs.filter((j) => j.technicianId === currentUser?.id) : allJobs

  const techBacklogCount = jobs.filter(
    (j) => !isClosedStatus(j.status) && !isPendingReturnStatus(j.status) && !isWaitingStatus(j.status),
  ).length
  const waitingCount = jobs.filter((j) => isWaitingStatus(j.status)).length
  const pendingReturnCount = jobs.filter((j) => isPendingReturnStatus(j.status)).length

  const overdueCount = jobs.filter((j) => isJobOverdue(j)).length
  const attentionCount = jobs.filter((j) => isAttentionNeeded(j)).length

  const needle = q.trim().toLowerCase()
  const rows = jobs.filter((j) => {
    const hideClosed = !status && !needle && quickFilter === 'ALL'
    if (hideClosed && isClosedStatus(j.status)) {
      return false
    }

    if (quickFilter === 'TECH_BACKLOG') {
      if (isClosedStatus(j.status) || isPendingReturnStatus(j.status) || isWaitingStatus(j.status)) {
        return false
      }
    } else if (quickFilter === 'WAITING') {
      if (!isWaitingStatus(j.status)) return false
    } else if (quickFilter === 'PENDING_RETURN') {
      if (!isPendingReturnStatus(j.status)) return false
    }

    return (
      (!status || j.status === status) &&
      (!onlyAttention || isAttentionNeeded(j)) &&
      (!needle || getSearchableText(j).includes(needle))
    )
  })

  const handleBarcodeDetected = React.useCallback(
    (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return
      const lower = code.toLowerCase()

      setStatus('')
      setQuickFilter('ALL')
      setOnlyAttention(false)
      setQ(code)

      const exactMatches = jobs.filter((j) => {
        if (j.jobNo.trim().toLowerCase() === lower) return true
        const serials = getAllSerials(j)
        return serials.some((s) => s.toLowerCase() === lower)
      })

      if (exactMatches.length === 1) {
        toast.success(`พบใบงาน ${exactMatches[0].jobNo} (${exactMatches[0].customerName}) กำลังเปิด...`)
        navigate({ to: '/jobs/$jobId', params: { jobId: exactMatches[0].id } })
        return
      }

      const partialMatches = jobs.filter((j) => getSearchableText(j).includes(lower))
      if (partialMatches.length > 0) {
        toast.success(`สแกนสำเร็จ: พบ ${partialMatches.length} ใบงานที่ตรงกับ "${code}"`)
      } else {
        toast.error(`ไม่พบใบงานที่ตรงกับรหัส "${code}"`)
      }
    },
    [jobs, navigate],
  )

  return (
    <>
      <PageHeader
        eyebrow="Repair jobs"
        title="รายการงานซ่อม"
        description={
          isTech
            ? 'แสดงเฉพาะงานที่ได้รับมอบหมายให้คุณ'
            : `ทั้งหมด ${jobs.length} ใบงาน · แสดงงานกำลังดำเนินงานและรอส่งคืน`
        }
        actions={
          !isTech && (
            <Button asChild size="lg">
              <Link to="/jobs/new"><PlusCircle /> รับแจ้งงานซ่อม</Link>
            </Button>
          )
        }
      />

      {/* Quick filter bar */}
      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setQuickFilter('TECH_BACKLOG')
            setStatus('')
          }}
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
            quickFilter === 'TECH_BACKLOG'
              ? 'border-amber-400 bg-amber-100 text-amber-950'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          <Wrench className="size-3.5 text-amber-600" />
          งานค้างช่าง ({techBacklogCount})
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickFilter('WAITING')
            setStatus('')
          }}
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
            quickFilter === 'WAITING'
              ? 'border-sky-400 bg-sky-100 text-sky-950'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          <Package className="size-3.5 text-sky-600" />
          รออะไหล่ / รออนุมัติ ({waitingCount})
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickFilter('PENDING_RETURN')
            setStatus('')
          }}
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
            quickFilter === 'PENDING_RETURN'
              ? 'border-indigo-400 bg-indigo-100 text-indigo-950'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          <Truck className="size-3.5 text-indigo-600" />
          รอส่งเครื่องคืน ({pendingReturnCount})
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickFilter('ALL')
            setStatus('')
          }}
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
            quickFilter === 'ALL' && !status
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          <Layers className="size-3.5" />
          งานทั้งหมด
        </button>
      </div>

      {attentionCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-amber-600" aria-hidden />
            <span>
              พบงานที่ต้องติดตามเร่งด่วน <strong className="font-bold">{attentionCount} ใบงาน</strong>
              {overdueCount > 0 && (
                <> (เกินกำหนดนัด <strong className="text-destructive">{overdueCount} งาน</strong>)</>
              )}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant={onlyAttention ? 'default' : 'outline'}
            className="h-8 text-xs"
            onClick={() => setOnlyAttention((v) => !v)}
          >
            {onlyAttention ? 'แสดงงานทั้งหมด' : `กรองเฉพาะงานค้าง / เกินนัด (${attentionCount})`}
          </Button>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && q.trim()) {
                  e.preventDefault()
                  handleBarcodeDetected(q)
                }
              }}
              placeholder="ค้นหาเลขที่ใบงาน ชื่อลูกค้า เบอร์โทร ประเภทเครื่อง ยี่ห้อ รุ่น S/N"
              aria-label="ค้นหางานซ่อม"
              className={cn('h-11 bg-card pl-9', q && 'pr-9')}
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="ล้างคำค้นหา"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setScannerOpen(true)}
            className="h-11 shrink-0 gap-1.5 border-primary/40 bg-card px-3 text-primary hover:bg-primary/10"
            title="สแกนบาร์โค้ด Serial No. เพื่อค้นหาใบงาน"
          >
            <ScanBarcode className="size-4" />
            <span className="hidden sm:inline">สแกน S/N</span>
          </Button>
        </div>

        <select
          aria-label="กรองสถานะ"
          className="native-select"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as JobStatus | '')
            setQuickFilter('ALL')
          }}
        >
          <option value="">ทุกสถานะ</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
      </div>

      {jobs.length === 0 ? (
        <EmptyState icon={ClipboardList} title="ยังไม่มีใบงาน" description="เมื่อมีการรับแจ้งงานซ่อม ใบงานจะแสดงที่นี่" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="ไม่พบใบงานที่ตรงกับการค้นหา"
          action={
            <Button
              variant="outline"
              onClick={() => {
                setQ('')
                setStatus('')
                setQuickFilter('ALL')
                setOnlyAttention(false)
              }}
            >
              ล้างตัวกรอง
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile: ticket cards */}
          <ul className="grid gap-3 md:hidden">
            {rows.map((j) => {
              const overdue = isJobOverdue(j)
              const elapsed = getElapsedBadge(j)
              const serials = getAllSerials(j)
              const symptomDisp = formatSymptomDisplay(j, serials)
              return (
                <li key={j.id}>
                  <Link
                    to="/jobs/$jobId"
                    params={{ jobId: j.id }}
                    title={symptomDisp.fullText}
                    className={cn(
                      'block rounded-2xl border bg-card p-4 active:scale-[0.99] transition-transform',
                      overdue ? 'border-destructive/60 bg-destructive/[0.03]' : 'border-border',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <JobNo>{j.jobNo}</JobNo>
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-semibold text-white">
                            <AlertTriangle className="size-2.5" /> เกินนัด
                          </span>
                        )}
                        <ElapsedPill elapsed={elapsed} />
                      </div>
                      <StatusWithSubBadge job={j} />
                    </div>
                    <p className="mt-2 font-medium">{j.customerName}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatMachineTitle(j)} · {symptomDisp.mainSymptom}
                    </p>
                    {symptomDisp.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {symptomDisp.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.label}
                            className={cn(
                              'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none',
                              TAG_TONE_CLASS[tag.tone],
                            )}
                          >
                            {tag.label}
                          </span>
                        ))}
                      </div>
                    )}
                    {serials.length > 0 && (
                      <p className="mt-1 font-ticket text-[11px] text-primary">
                        S/N: {serials.join(', ')}
                      </p>
                    )}
                    <div className="mt-3 flex justify-between border-t border-dashed border-border pt-2 text-xs text-muted-foreground">
                      <span>ช่าง: {j.technicianId ? profileName(j.technicianId) : 'ยังไม่มอบหมาย'}</span>
                      <span className={cn(overdue && 'font-semibold text-destructive')}>
                        {j.appointmentAt ? `นัด ${fmtDateTime(j.appointmentAt)}` : 'ยังไม่ระบุนัด'}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>

          {/* Desktop: table */}
          <div className="hidden rounded-2xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>เลขที่ใบงาน</TableHead>
                  <TableHead>ลูกค้า</TableHead>
                  <TableHead>เครื่อง / อาการ</TableHead>
                  <TableHead>ช่าง</TableHead>
                  <TableHead>นัดหมาย</TableHead>
                  <TableHead>ความเร่งด่วน</TableHead>
                  <TableHead>สถานะ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((j) => {
                  const overdue = isJobOverdue(j)
                  const elapsed = getElapsedBadge(j)
                  const serials = getAllSerials(j)
                  const symptomDisp = formatSymptomDisplay(j, serials)
                  return (
                    <TableRow
                      key={j.id}
                      className={cn('group', overdue && 'bg-destructive/[0.04] hover:bg-destructive/[0.08]')}
                    >
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link to="/jobs/$jobId" params={{ jobId: j.id }} className="hover:underline">
                            <JobNo>{j.jobNo}</JobNo>
                          </Link>
                          {overdue && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-semibold text-white">
                              <AlertTriangle className="size-2.5" /> เกินนัด
                            </span>
                          )}
                          <ElapsedPill elapsed={elapsed} />
                        </div>
                        <p className="text-[11px] text-muted-foreground">{fmtDateTime(j.receivedAt)}</p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{j.customerName}</p>
                        <p className="font-ticket text-xs text-muted-foreground">{j.phone}</p>
                      </TableCell>
                      <TableCell className="max-w-72" title={symptomDisp.fullText}>
                        <p className="font-medium">{formatMachineTitle(j)}</p>
                        <p className="truncate text-xs text-muted-foreground">{symptomDisp.mainSymptom}</p>
                        {symptomDisp.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {symptomDisp.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag.label}
                                className={cn(
                                  'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none',
                                  TAG_TONE_CLASS[tag.tone],
                                )}
                              >
                                {tag.label}
                              </span>
                            ))}
                          </div>
                        )}
                        {serials.length > 0 && (
                          <p className="mt-1 truncate font-ticket text-[11px] text-primary">
                            S/N: {serials.join(', ')}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className={cn(!j.technicianId && 'text-muted-foreground')}>
                        {j.technicianId ? profileName(j.technicianId) : '—'}
                      </TableCell>
                      <TableCell className={cn(overdue && 'font-semibold text-destructive')}>
                        {j.appointmentAt ? fmtDateTime(j.appointmentAt) : '—'}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'text-xs',
                            (j.urgency === 'URGENT' || j.urgency === 'HIGH') && 'font-semibold text-destructive',
                          )}
                        >
                          {URGENCY_LABEL[j.urgency]}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusWithSubBadge job={j} />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <BarcodeSearchDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={handleBarcodeDetected}
      />
    </>
  )
}
