import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { MM_PER_PT } from '@/geo/scale'
import { loadPdf } from '@/pdf/pdfjs'
import type { GameMap } from './legs'

export interface GameMapPage {
  page: PDFPageProxy
  sizeMm: [number, number]
}

// The open map file, shared by its courses (one page each).
let openDoc: { file: string; doc: Promise<PDFDocumentProxy> } | null = null

/** Loads a map's page from `public/game-maps/`. */
export async function loadMapPage({ file, page: pageNumber }: GameMap): Promise<GameMapPage> {
  if (openDoc?.file !== file) {
    void openDoc?.doc.then((d) => d.loadingTask.destroy()).catch(() => {})
    const doc = (async () => {
      const res = await fetch(`/game-maps/${file}`)
      // The dev server answers a missing file with the app page.
      if (!res.ok || !res.headers.get('content-type')?.includes('pdf')) {
        throw new Error(`Map not available: put ${file} in public/game-maps/.`)
      }
      return loadPdf(new File([await res.blob()], file))
    })()
    openDoc = { file, doc }
    doc.catch(() => {
      if (openDoc?.doc === doc) openDoc = null
    })
  }
  const page = await (await openDoc.doc).getPage(pageNumber)
  const viewport = page.getViewport({ scale: 1 })
  return { page, sizeMm: [viewport.width * MM_PER_PT, viewport.height * MM_PER_PT] }
}
