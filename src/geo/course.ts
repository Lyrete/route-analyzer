import type { Coord } from './leg'

/** A course is an ordered list of controls: start, numbered controls, finish (the last one). */
export type ControlKind = 'start' | 'control' | 'finish'

export function controlKind(index: number, count: number): ControlKind {
  if (index === 0) return 'start'
  return index === count - 1 ? 'finish' : 'control'
}

/** 'S', '1', '2', …, 'F'. */
export function controlLabel(index: number, count: number): string {
  const kind = controlKind(index, count)
  if (kind === 'start') return 'S'
  if (kind === 'finish') return 'F'
  return String(index)
}

export interface CourseLeg {
  startId: string
  endId: string
  /** E.g. 'S–1', '1–2', '3–F'. */
  label: string
}

export function courseLegs(controls: readonly { id: string }[]): CourseLeg[] {
  const n = controls.length
  return controls.slice(1).map((c, i) => ({
    startId: controls[i].id,
    endId: c.id,
    label: `${controlLabel(i, n)}–${controlLabel(i + 1, n)}`,
  }))
}

/**
 * Where to put a control number: `offset` away from `cur`, in the middle of the widest gap
 * between the lines to the previous and next control (so it stays clear of them).
 */
export function numberPosition(prev: Coord | null, cur: Coord, next: Coord | null, offset: number): Coord {
  const angles = [prev, next]
    .filter((p): p is Coord => !!p && (p[0] !== cur[0] || p[1] !== cur[1]))
    .map((p) => Math.atan2(p[1] - cur[1], p[0] - cur[0]))
    .sort((a, b) => a - b)
  let angle = Math.PI / 4 // upper right when there are no lines
  if (angles.length === 1) angle = angles[0] + Math.PI
  else if (angles.length === 2) {
    const [a, b] = angles
    // Two gaps: from a to b, and from b around to a.
    angle = b - a > Math.PI ? (a + b) / 2 : (a + b) / 2 + Math.PI
  }
  return [cur[0] + Math.cos(angle) * offset, cur[1] + Math.sin(angle) * offset]
}

/**
 * Rotation (radians clockwise from up, map axes) that points a start triangle at the first control.
 */
export function startRotation(start: Coord, first: Coord): number {
  return Math.atan2(first[0] - start[0], first[1] - start[1])
}
