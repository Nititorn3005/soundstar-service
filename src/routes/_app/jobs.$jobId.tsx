<button
  type="button"
  role="menuitem"
  onClick={handleCopyJobSummary}
  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
>
  {copiedSummary ? (
    <Check className="size-4 text-emerald-600" />
  ) : (
    <Copy className="size-4 text-primary" />
  )}
  <span>{copiedSummary ? 'คัดลอกสรุปงานแล้ว!' : 'คัดลอกสรุปงาน'}</span>
</button>
