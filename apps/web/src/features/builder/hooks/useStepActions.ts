import { useTranslation } from 'react-i18next'
import { useBuilder } from '../model/builderContext'

export function useStepActions(key: string) {
  const { t } = useTranslation()
  const { selectedKey, select, dispatch, announce } = useBuilder()

  return {
    move: (offset: -1 | 1) => {
      dispatch({ type: 'move', key, offset })
      announce(t(offset < 0 ? 'builder.announce.movedUp' : 'builder.announce.movedDown', { key }))
    },
    remove: () => {
      dispatch({ type: 'remove', key })
      if (selectedKey === key) select(null)
      announce(t('builder.announce.removed', { key }))
    },
  }
}
