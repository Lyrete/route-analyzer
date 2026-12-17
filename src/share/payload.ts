/**
 * A course shared as a link: the course, its routes and leg heights, plus a cropped image of
 * the map around it (the map itself is never uploaded). Coordinates stay in page millimetres.
 */
import { courseLegs } from '@/geo/course'
import { MAP_STANDARD_IDS, type MapStandardId } from '@/geo/standards'
import type { ExtentMm } from '@/pdf/renderRegion'
import { type Control, isLegRoute, legKey, type Route } from '@/state/store'

const VERSION = 1
/** Paper around the course that the shared image includes. */
const PADDING_MM = 15

export type SharedImageType = 'image/webp' | 'image/jpeg'

export interface SharedCourse {
  name: string
  pageSizeMm: [number, number]
  /** Where the image goes on the page. */
  crop: ExtentMm
  imageType: SharedImageType
  originalScale: number
  targetScale: number | null
  mapStandard: MapStandardId
  contourInterval: number
  /** Control centres in course order. */
  controls: number[][]
  /** `leg` i runs from `controls[i]` to `controls[i + 1]`. */
  routes: { leg: number; name: string; color: string; waypoints: number[][] }[]
  /** Height differences by leg index. */
  legHeights: Record<number, number>
}

export interface CourseContent {
  controls: Control[]
  routes: Route[]
  legHeights: Record<string, number>
}

type ShareSettings = Omit<SharedCourse, 'controls' | 'routes' | 'legHeights'>

const round = (n: number) => Math.round(n * 100) / 100
const roundCoord = (c: number[]) => c.map(round)

/** The course's controls, its legs' routes and heights, in shareable form. */
export function toSharedCourse(content: CourseContent, settings: ShareSettings): SharedCourse {
  const legs = courseLegs(content.controls)
  const routes: SharedCourse['routes'] = []
  const legHeights: Record<number, number> = {}
  legs.forEach((ids, leg) => {
    for (const r of content.routes.filter((r) => isLegRoute(r, ids))) {
      routes.push({ leg, name: r.name, color: r.color, waypoints: r.waypoints.map(roundCoord) })
    }
    const dh = content.legHeights[legKey(ids)]
    if (dh != null) legHeights[leg] = dh
  })
  return { ...settings, controls: content.controls.map((c) => roundCoord(c.coord)), routes, legHeights }
}

/** Store content for a shared course, with new ids. */
export function fromSharedCourse(shared: SharedCourse): CourseContent {
  const controls = shared.controls.map((coord) => ({ id: crypto.randomUUID(), coord }))
  const legs = courseLegs(controls)
  const routes: Route[] = shared.routes
    .filter((r) => legs[r.leg])
    .map((r) => ({
      id: crypto.randomUUID(),
      name: r.name,
      color: r.color,
      fromId: legs[r.leg].startId,
      toId: legs[r.leg].endId,
      waypoints: r.waypoints,
    }))
  const legHeights: Record<string, number> = {}
  for (const [leg, dh] of Object.entries(shared.legHeights)) {
    const ids = legs[Number(leg)]
    if (ids) legHeights[legKey(ids)] = dh
  }
  return { controls, routes, legHeights }
}

/** Area around the controls and routes, padded and clamped to the page. */
export function courseExtent(points: number[][], [pageW, pageH]: [number, number]): ExtentMm {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return [
    Math.max(0, Math.min(...xs) - PADDING_MM),
    Math.max(0, Math.min(...ys) - PADDING_MM),
    Math.min(pageW, Math.max(...xs) + PADDING_MM),
    Math.min(pageH, Math.max(...ys) + PADDING_MM),
  ]
}

// --- Binary form: [version][u32 JSON length][deflated JSON][image] as base64url ---

async function transform(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}

export async function pack(course: SharedCourse, image: Uint8Array): Promise<string> {
  const json = await transform(new TextEncoder().encode(JSON.stringify(course)), new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(5 + json.length + image.length)
  bytes[0] = VERSION
  new DataView(bytes.buffer).setUint32(1, json.length)
  bytes.set(json, 5)
  bytes.set(image, 5 + json.length)
  return toBase64Url(bytes)
}

const BAD_LINK = 'The shared link is broken or incomplete.'

export async function unpack(text: string): Promise<{ course: SharedCourse; image: Uint8Array }> {
  let bytes: Uint8Array
  try {
    bytes = fromBase64Url(text)
  } catch {
    throw new Error(BAD_LINK)
  }
  if (bytes.length < 5) throw new Error(BAD_LINK)
  if (bytes[0] !== VERSION) throw new Error('The shared link is from a newer version of the app.')
  const jsonLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(1)
  if (5 + jsonLength > bytes.length) throw new Error(BAD_LINK)
  let course: unknown
  try {
    const json = await transform(bytes.subarray(5, 5 + jsonLength), new DecompressionStream('deflate-raw'))
    course = JSON.parse(new TextDecoder().decode(json))
  } catch {
    throw new Error(BAD_LINK)
  }
  if (!validCourse(course)) throw new Error(BAD_LINK)
  return { course, image: bytes.slice(5 + jsonLength) }
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const isCoord = (c: unknown) => Array.isArray(c) && c.length === 2 && c.every(isNum)

function validCourse(c: unknown): c is SharedCourse {
  if (!c || typeof c !== 'object') return false
  const s = c as SharedCourse
  return (
    typeof s.name === 'string' &&
    isCoord(s.pageSizeMm) &&
    Array.isArray(s.crop) && s.crop.length === 4 && s.crop.every(isNum) &&
    (s.imageType === 'image/webp' || s.imageType === 'image/jpeg') &&
    isNum(s.originalScale) && s.originalScale > 0 &&
    (s.targetScale === null || (isNum(s.targetScale) && s.targetScale > 0)) &&
    MAP_STANDARD_IDS.includes(s.mapStandard) &&
    isNum(s.contourInterval) &&
    Array.isArray(s.controls) && s.controls.every(isCoord) &&
    Array.isArray(s.routes) &&
    s.routes.every(
      (r) =>
        Number.isInteger(r.leg) &&
        typeof r.name === 'string' &&
        typeof r.color === 'string' &&
        Array.isArray(r.waypoints) &&
        r.waypoints.every(isCoord),
    ) &&
    !!s.legHeights && typeof s.legHeights === 'object' && Object.values(s.legHeights).every(isNum)
  )
}
