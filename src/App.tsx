import { Button } from '@/components/ui/button'

export default function App() {
  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 items-center justify-between border-b px-4">
        <h1 className="font-heading text-sm font-semibold">Route Analyzer</h1>
        <Button size="sm" variant="outline" disabled>
          Upload map
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="flex flex-1 items-center justify-center bg-muted/40 text-sm text-muted-foreground">
          Map
        </main>
        <aside className="w-80 border-l p-4 text-sm text-muted-foreground">Sidebar</aside>
      </div>
    </div>
  )
}
