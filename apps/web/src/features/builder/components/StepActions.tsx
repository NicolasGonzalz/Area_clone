import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { useStepActions } from '../hooks/useStepActions'
import { useBuilder } from '../model/builderContext'
import { locate, reactionsAt } from '../model/draft'
import styles from './Panel.module.css'

type Props = {
  nodeKey: string
}

export default function StepActions({ nodeKey }: Props) {
  const { t } = useTranslation()
  const { draft } = useBuilder()
  const { move, remove } = useStepActions(nodeKey)
  const position = locate(draft, nodeKey)
  const count = position ? reactionsAt(draft, position.location).length : 0

  return (
    <div className={styles.actions} role="group" aria-label={t('builder.panel.actions')}>
      {position && (
        <>
          <Button variant="outline" size="sm" isDisabled={position.index === 0} onPress={() => move(-1)}>
            {t('builder.panel.moveBefore')}
          </Button>
          <Button variant="outline" size="sm" isDisabled={position.index === count - 1} onPress={() => move(1)}>
            {t('builder.panel.moveAfter')}
          </Button>
        </>
      )}
      <Button variant="outline" size="sm" onPress={remove}>{t('builder.panel.remove')}</Button>
    </div>
  )
}
