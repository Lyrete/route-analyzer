import { describe, expect, it } from 'vitest'
import { courseExtent, fromSharedCourse, pack, type SharedCourse, toSharedCourse, unpack } from '@/share/payload'
import { legKey } from '@/state/store'

const SETTINGS = {
  name: 'map',
  pageSizeMm: [210, 297] as [number, number],
  crop: [0, 0, 100, 100] as [number, number, number, number],
  imageType: 'image/webp' as const,
  originalScale: 4000,
  targetScale: null,
  mapStandard: 'issprom-2019' as const,
  contourInterval: 2,
}

const controls = [
  { id: 'a', coord: [10.123, 20] },
  { id: 'b', coord: [30, 40] },
  { id: 'c', coord: [50, 60] },
]
const route = (id: string, fromId: string, toId: string) => ({
  id,
  name: `Route ${id}`,
  color: '#f00',
  fromId,
  toId,
  waypoints: [[1, 2]],
})

describe('toSharedCourse / fromSharedCourse', () => {
  it('keeps course legs’ routes and heights and drops others', () => {
    const shared = toSharedCourse(
      {
        controls,
        routes: [route('1', 'a', 'b'), route('2', 'b', 'c'), route('free', 'x', 'y'), route('skip', 'a', 'c')],
        legHeights: { [legKey({ startId: 'b', endId: 'c' })]: 3, 'x:y': 5 },
      },
      SETTINGS,
    )
    expect(shared.controls[0]).toEqual([10.12, 20])
    expect(shared.routes.map((r) => [r.leg, r.name])).toEqual([
      [0, 'Route 1'],
      [1, 'Route 2'],
    ])
    expect(shared.legHeights).toEqual({ 1: 3 })

    const back = fromSharedCourse(shared)
    expect(back.controls.map((c) => c.coord)).toEqual(shared.controls)
    expect(back.controls[0].id).not.toBe('a')
    const [c0, c1, c2] = back.controls.map((c) => c.id)
    expect(back.routes.map((r) => [r.fromId, r.toId])).toEqual([
      [c0, c1],
      [c1, c2],
    ])
    expect(back.legHeights).toEqual({ [`${c1}:${c2}`]: 3 })
  })
})

describe('courseExtent', () => {
  it('pads the points and clamps to the page', () => {
    expect(courseExtent([[5, 50], [100, 290]], [210, 297])).toEqual([0, 35, 115, 297])
  })
})

describe('pack / unpack', () => {
  const course: SharedCourse = { ...SETTINGS, controls: [[1, 2], [3, 4]], routes: [], legHeights: {} }

  it('round-trips the course and image', async () => {
    const image = new Uint8Array([1, 2, 3, 255])
    const text = await pack(course, image)
    expect(text).toMatch(/^[\w-]+$/)
    const out = await unpack(text)
    expect(out.course).toEqual(course)
    expect([...out.image]).toEqual([...image])
  })

  it('rejects broken links', async () => {
    const text = await pack(course, new Uint8Array([1]))
    await expect(unpack(text.slice(0, 10))).rejects.toThrow(/broken/)
    await expect(unpack('!!')).rejects.toThrow(/broken/)
    await expect(unpack(await pack({ ...course, mapStandard: 'nope' as never }, new Uint8Array()))).rejects.toThrow(/broken/)
  })
})
