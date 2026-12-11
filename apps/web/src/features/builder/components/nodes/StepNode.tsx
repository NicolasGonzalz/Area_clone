import { Handle, Position } from '@xyflow/react'
import type { Node, NodeProps } from '@xyflow/react'
import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useBuilder } from '../../model/builderContext'
import { useStepActions } from '../../hooks/useStepActions'
import ServiceIcon from '../../../../shared/catalog/ServiceIcon'
import { nodeName, serviceName } from '../../model/labels'
import type { StepNodeData } from '../../model/layout'
import { ChevronLeft, ChevronRight, Cross } from './icons'
import styles from './FlowNodes.module.css'

export default function StepNode({ data }: NodeProps<Node<StepNodeData, 'step'>>) {
  const { t, i18n } = useTranslation()
  const { catalog, selectedKey, select, issues, showIssues } = useBuilder()
  const { move, remove } = useStepActions(data.nodeKey)
  const service = serviceName(catalog, data.service, i18n.language)
  const name = nodeName(catalog, data.service, data.type, i18n.language)
  const hasIssue = showIssues && issues.some((issue) => issue.key === data.nodeKey)
  const isSelected = selectedKey === data.nodeKey
  const branch = data.location === 'then' || data.location === 'else' ? ` · ${t(`builder.locations.${data.location}`)}` : ''

  return (
    <div className={`${styles.step} ${isSelected ? styles.selected : ''} ${hasIssue ? styles.invalid : ''} ${data.isTrigger ? styles.trigger : ''}`}>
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
      {!data.isTrigger && (
        <div className={`${styles.tools} nodrag nopan`}>
          <Button className={styles.tool} isDisabled={!data.canMoveBefore} onPress={() => move(-1)} aria-label={t('builder.node.moveUp', { key: data.nodeKey })}>
            <ChevronLeft />
          </Button>
          <Button className={styles.tool} isDisabled={!data.canMoveAfter} onPress={() => move(1)} aria-label={t('builder.node.moveDown', { key: data.nodeKey })}>
            <ChevronRight />
          </Button>
          <Button className={styles.tool} onPress={remove} aria-label={t('builder.node.remove', { key: data.nodeKey })}>
            <Cross />
          </Button>
        </div>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className={styles.handle} />
    </div>
  )
}
