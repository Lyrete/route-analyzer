import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEFAULT_SCALE, formatScale, SCALE_PRESETS } from '@/geo/scale'

const SAME = 'same'
const CUSTOM = 'custom'
const MIN_SCALE = 500
const MAX_SCALE = 100000

export interface ScaleFieldProps {
  label: string
  help: string
  value: number | null
  onChange: (scale: number | null) => void
  /** Offer a "same as original" option that maps to null. */
  sameLabel?: string
}

export function ScaleField({ label, help, value, onChange, sameLabel }: ScaleFieldProps) {
  const id = useId()
  const isPreset = value != null && (SCALE_PRESETS as readonly number[]).includes(value)
  const [custom, setCustom] = useState(value != null && !isPreset)
  const [draft, setDraft] = useState(value != null ? String(value) : '')

  const selectValue = custom ? CUSTOM : value == null ? SAME : isPreset ? String(value) : CUSTOM

  const commitDraft = () => {
    const n = Number(draft.replace(/\s/g, ''))
    if (Number.isFinite(n) && n >= MIN_SCALE && n <= MAX_SCALE) onChange(Math.round(n))
    else setDraft(value != null ? String(value) : '')
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Select
          value={selectValue}
          onValueChange={(v) => {
            if (v === SAME) {
              setCustom(false)
              onChange(null)
            } else if (v === CUSTOM) {
              setCustom(true)
              setDraft(value != null ? String(value) : '')
            } else {
              setCustom(false)
              onChange(Number(v))
            }
          }}
        >
          <SelectTrigger id={id} className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sameLabel && <SelectItem value={SAME}>{sameLabel}</SelectItem>}
            {SCALE_PRESETS.map((s) => (
              <SelectItem key={s} value={String(s)}>
                {formatScale(s)}
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM}>Custom…</SelectItem>
          </SelectContent>
        </Select>
        {selectValue === CUSTOM && (
          <div className="flex flex-1 items-center gap-1 text-sm">
            <span className="text-muted-foreground">1:</span>
            <Input
              inputMode="numeric"
              value={draft}
              placeholder={String(DEFAULT_SCALE)}
              aria-label={`${label} denominator`}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => e.key === 'Enter' && commitDraft()}
            />
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{help}</p>
    </div>
  )
}
