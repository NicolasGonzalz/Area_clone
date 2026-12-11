import { useTranslation } from 'react-i18next'
import { useFocusOnChange } from '../hooks/useFocusOnChange'
import { useBuilder } from '../model/builderContext'
import { allReactions, triggerKey } from '../model/draft'
import { nodeName, serviceName } from '../model/labels'
import ConditionForm from './ConditionForm'
import NodeForm from './NodeForm'
import NodePicker from './NodePicker'
import StepActions from './StepActions'
import styles from './Panel.module.css'

export default function Panel() {
  const { t, i18n } = useTranslation()
  const { draft, catalog, selectedKey, isEditing, picker } = useBuilder()
  const reaction = allReactions(draft).find((item) => item.key === selectedKey)
  const node = selectedKey === triggerKey ? draft.trigger : reaction
  const isCondition = Boolean(draft.condition && selectedKey === draft.condition.key)
  useFocusOnChange(picker ? `picker:${picker}` : (selectedKey ?? ''), () => document.getElementById('panel-title')?.focus())

  if (picker) {
    return (
      <aside className={styles.panel} aria-labelledby="panel-title">
        <NodePicker key={picker} target={picker} />
      </aside>
    )
  }

  return (
    <aside className={styles.panel} aria-labelledby="panel-title">
      {node && selectedKey ? (
        <>
          <p className={styles.kicker}>{t('builder.panel.selected', { key: selectedKey })}</p>
          <h2 id="panel-title" tabIndex={-1} className={styles.title}>
            {serviceName(catalog, node.service, i18n.language)} - {nodeName(catalog, node.service, node.type, i18n.language)}
          </h2>
          {selectedKey === triggerKey && isEditing && <p className={styles.description}>{t('builder.panel.triggerLocked')}</p>}
          {selectedKey !== triggerKey && <StepActions nodeKey={selectedKey} />}
          <NodeForm key={selectedKey} nodeKey={selectedKey} service={node.service} type={node.type} config={node.config} />
        </>
      ) : isCondition && draft.condition ? (
        <>
          <p className={styles.kicker}>{t('builder.panel.selected', { key: draft.condition.key })}</p>
          <h2 id="panel-title" tabIndex={-1} className={styles.title}>{t('builder.node.condition')}</h2>
          <StepActions nodeKey={draft.condition.key} />
          <ConditionForm condition={draft.condition} />
        </>
      ) : (
        <>
          <h2 id="panel-title" tabIndex={-1} className={styles.title}>{t('builder.panel.emptyTitle')}</h2>
          <p className={styles.description}>{t('builder.panel.emptyText')}</p>
        </>
      )}
    </aside>
  )
}
