import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router'

export function useUnsavedChanges(isDirty: boolean, message: string) {
  const dirtyRef = useRef(isDirty)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirtyRef.current && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    dirtyRef.current = isDirty
  }, [isDirty])

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(message)) blocker.proceed()
    else blocker.reset()
  }, [blocker, message])

  return {
    markSaved: () => {
      dirtyRef.current = false
    },
  }
}
