import { Handle, Position } from '@xyflow/react'
import type { Node, NodeProps } from '@xyflow/react'
import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useBuilder } from '../../model/builderContext'
import { useRevealOnFocus } from '../../hooks/useRevealOnFocus'
import ServiceIcon from '../../../../shared/catalog/ServiceIcon'
import { nodeName, serviceName } from '../../model/labels'
import type { StepNodeData } from '../../model/layout'
import styles from './FlowNodes.module.css'

export default function StepNode({ id, data }: NodeProps<Node<StepNodeData, 'step'>>) {
  const { t, i18n } = useTranslation()
  const { catalog, selectedKey, select, issues, showIssues } = useBuilder()
  const reveal = useRevealOnFocus(id)
  const service = serviceName(catalog, data.service, i18n.language)
  const name = nodeName(catalog, data.service, data.type, i18n.language)
  const hasIssue = showIssues && issues.some((issue) => issue.key === data.nodeKey)
  const isSelected = selectedKey === data.nodeKey
  const branch = data.location === 'then' || data.location === 'else' ? ` · ${t(`builder.locations.${data.location}`)}` : ''

  return (
    <div className={`${styles.step} ${isSelected ? styles.selected : ''} ${hasIssue ? styles.invalid : ''} ${data.isTrigger ? styles.trigger : ''}`} onFocus={reveal}>
      {!data.isTrigger && <Handle type="target" position={Position.Left} isConnectable={false} className={styles.handle} />}
      <Button className={`${styles.main} nodrag nopan`} aria-pressed={isSelected} onPress={() => select(data.nodeKey)}>
        <ServiceIcon serviceId={data.service} name={service} />
        <span className={styles.text}>
          <span className={styles.kind}>
            {data.isTrigger ? t('builder.node.trigger') : `${t('builder.node.reaction')} · ${data.nodeKey}${branch}`}
          </span>
          <span className={styles.name}>{name}</span>
          <span className={styles.service}>{service}</span>
          {hasIssue && <span className={styles.issue}>{t('builder.node.hasIssue')}</span>}
        </span>
      </Button>
      <Handle type="source" position={Position.Right} isConnectable={false} className={styles.handle} />
    </div>
  )
}
