import { UploadIcon } from 'lucide-react'
import { type ComponentProps, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useMapStore } from '@/state/store'

type ButtonProps = ComponentProps<typeof Button>

export function UploadButton({
  size = 'sm',
  variant = 'outline',
  label = 'Upload map',
}: {
  size?: ButtonProps['size']
  variant?: ButtonProps['variant']
  label?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const openFile = useMapStore((s) => s.openFile)
  const loading = useMapStore((s) => s.loading)

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void openFile(file)
          e.target.value = ''
        }}
      />
      <Button size={size} variant={variant} disabled={loading} onClick={() => inputRef.current?.click()}>
        <UploadIcon />
        {label}
      </Button>
    </>
  )
}
