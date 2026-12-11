import { UploadIcon } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useMapStore } from '@/state/store'

export function UploadButton() {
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
      <Button size="sm" variant="outline" disabled={loading} onClick={() => inputRef.current?.click()}>
        <UploadIcon />
        Upload map
      </Button>
    </>
  )
}
