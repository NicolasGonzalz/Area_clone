import type { FocusEvent } from 'react'
import { useReactFlow } from '@xyflow/react'

export function useRevealOnFocus(id: string) {
  const { getInternalNode, getViewport, setCenter } = useReactFlow()

  return (event: FocusEvent<HTMLElement>) => {
    const pane = event.currentTarget.closest<HTMLElement>('.react-flow')
    const node = getInternalNode(id)
    if (!pane || !node) return
    const { x: panX, y: panY, zoom } = getViewport()
    const { x, y } = node.internals.positionAbsolute
    const width = node.measured.width ?? 0
    const height = node.measured.height ?? 0
    const left = x * zoom + panX
    const top = y * zoom + panY
    if (left >= 0 && top >= 0 && left + width * zoom <= pane.clientWidth && top + height * zoom <= pane.clientHeight) return
    void setCenter(x + width / 2, y + height / 2, { zoom })
  }
}
