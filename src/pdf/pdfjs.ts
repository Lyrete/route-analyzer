import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// Parsing worker.
GlobalWorkerOptions.workerSrc = workerSrc
// Renderer worker: pages are drawn on an OffscreenCanvas off the main thread, so large
// renders don't block panning. pdf.js falls back to main-thread rendering if unavailable.
GlobalWorkerOptions.rendererSrc = rendererSrc

export async function loadPdf(file: File): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(await file.arrayBuffer())
  return getDocument({ data }).promise
}
