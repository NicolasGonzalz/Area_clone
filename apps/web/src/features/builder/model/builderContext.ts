import { createContext, useContext } from 'react'
import type { Dispatch } from 'react'
import type { Catalog } from '../../../shared/catalog/useCatalog'
import type { Draft, Location } from './draft'
import type { BuilderAction } from './reducer'
import type { Issue } from './validate'

export type PickerTarget = Location | 'trigger'

export type BuilderContextValue = {
  draft: Draft
  dispatch: Dispatch<BuilderAction>
  catalog: Catalog | undefined
  selectedKey: string | null
  select: (key: string | null) => void
  picker: PickerTarget | null
  openPicker: (target: PickerTarget) => void
  closePicker: () => void
  issues: Issue[]
  showIssues: boolean
  isEditing: boolean
  announce: (message: string) => void
}

export const BuilderContext = createContext<BuilderContextValue | null>(null)

export function useBuilder() {
  const value = useContext(BuilderContext)
  if (!value) throw new Error('useBuilder must be used inside BuilderContext')
  return value
}
