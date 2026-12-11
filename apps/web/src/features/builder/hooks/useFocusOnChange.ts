import { useEffect, useRef } from 'react'

export function useFocusOnChange(view: string, focus: () => void) {
  const previous = useRef(view)

  useEffect(() => {
    if (previous.current === view) return
    previous.current = view
    focus()
  }, [view, focus])
}
