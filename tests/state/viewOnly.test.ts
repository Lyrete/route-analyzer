import { describe, expect, it } from 'vitest'
import { useMapStore } from '@/state/store'

describe('viewOnly', () => {
  it('blocks the course and leg tools but allows measuring', () => {
    useMapStore.setState({ viewOnly: true, tool: 'pan' })
    const { setTool } = useMapStore.getState()
    setTool('course')
    setTool('leg')
    expect(useMapStore.getState().tool).toBe('pan')
    setTool('measure')
    expect(useMapStore.getState().tool).toBe('measure')
  })
})
