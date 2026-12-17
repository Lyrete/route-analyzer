import { renderRegion } from '@/pdf/renderRegion'
import { courseLegs } from '@/geo/course'
import { isLegRoute, type MapState, useMapStore } from '@/state/store'
import { imagePdf } from './imagePdf'
import { courseExtent, fromSharedCourse, pack, type SharedImageType, toSharedCourse, unpack } from './payload'

export const SHARE_PREFIX = '#share='

/** Image budget: links much longer than this get cut by chat apps and address bars. */
const MAX_IMAGE_BYTES = 200 * 1024
/** Resolutions (px per paper mm) and qualities to try, best first. */
const PX_PER_MM = [6, 5, 4, 3]
const QUALITIES = [0.7, 0.5]

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the map image.'))), type, quality),
  )

/** Encodes as WebP, or JPEG where the browser can't make WebP (Safari). */
async function encode(canvas: HTMLCanvasElement, quality: number): Promise<{ blob: Blob; type: SharedImageType }> {
  const webp = await toBlob(canvas, 'image/webp', quality)
  if (webp.type === 'image/webp') return { blob: webp, type: 'image/webp' }
  return { blob: await toBlob(canvas, 'image/jpeg', quality), type: 'image/jpeg' }
}

export interface ShareLink {
  url: string
  /** Length of the link in characters. */
  length: number
}

/** A link with the course, its routes and leg heights, and an image of the map around it. */
export async function createShareLink(s: MapState): Promise<ShareLink> {
  if (!s.page || !s.pageSizeMm || s.controls.length < 2) throw new Error('Place a course first.')
  const legs = courseLegs(s.controls)
  const routes = s.routes.filter((r) => legs.some((ids) => isLegRoute(r, ids)))
  const crop = courseExtent([...s.controls.map((c) => c.coord), ...routes.flatMap((r) => r.waypoints)], s.pageSizeMm)

  let best: { blob: Blob; type: SharedImageType; crop: typeof crop } | null = null
  search: for (const pxPerMm of PX_PER_MM) {
    const rendered = await renderRegion(s.page, s.pageSizeMm, crop, 1 / pxPerMm, 1).promise
    for (const quality of QUALITIES) {
      const encoded = await encode(rendered.image, quality)
      if (!best || encoded.blob.size < best.blob.size) best = { ...encoded, crop: rendered.extent }
      if (encoded.blob.size <= MAX_IMAGE_BYTES) {
        best = { ...encoded, crop: rendered.extent }
        break search
      }
    }
  }
  if (!best) throw new Error('Could not create the map image.')

  const course = toSharedCourse(s, {
    name: (s.fileName ?? 'map').replace(/\.pdf$/i, '').replace(/ \(shared\)$/, ''),
    pageSizeMm: s.pageSizeMm,
    crop: best.crop,
    imageType: best.type,
    originalScale: s.originalScale,
    targetScale: s.targetScale,
    mapStandard: s.mapStandard,
    contourInterval: s.contourInterval,
  })
  const data = await pack(course, new Uint8Array(await best.blob.arrayBuffer()))
  const url = `${location.origin}${location.pathname}${SHARE_PREFIX}${data}`
  return { url, length: url.length }
}

/** Re-encodes the shared image as JPEG (what PDF can hold). */
async function toJpeg(image: Uint8Array, type: SharedImageType) {
  const bitmap = await createImageBitmap(new Blob([image as BlobPart], { type }))
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.95)).arrayBuffer())
  return { jpeg, size: [canvas.width, canvas.height] as [number, number] }
}

/** Opens the map and course of a share link (`#share=…`). */
export async function openShareLink(hash: string) {
  const { course, image } = await unpack(hash.slice(SHARE_PREFIX.length))
  const { jpeg, size } = await toJpeg(image, course.imageType)
  const pdf = imagePdf(jpeg, size, course.pageSizeMm, course.crop)
  const store = useMapStore.getState()
  await store.openFile(new File([pdf], `${course.name} (shared).pdf`, { type: 'application/pdf' }), {
    promptScale: false,
  })
  if (!useMapStore.getState().page) return
  const content = fromSharedCourse(course)
  const legs = courseLegs(content.controls)
  useMapStore.setState({
    ...content,
    selectedLeg: legs[0] ? { kind: 'course', startId: legs[0].startId, endId: legs[0].endId } : { kind: 'free' },
    originalScale: course.originalScale,
    targetScale: course.targetScale,
    mapStandard: course.mapStandard,
    mapStandardSource: 'user',
    mapStandardEvidence: null,
    contourInterval: course.contourInterval,
    tool: 'pan',
    viewOnly: true,
  })
}
