import { Handle, Position } from '@xyflow/react'
import type { Node, NodeProps } from '@xyflow/react'
import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useBuilder } from '../../model/builderContext'
import { useRevealOnFocus } from '../../hooks/useRevealOnFocus'
import type { ConditionNodeData } from '../../model/layout'
import styles from './FlowNodes.module.css'

export default function ConditionNode({ id, data }: NodeProps<Node<ConditionNodeData, 'condition'>>) {
  const { t } = useTranslation()
  const { draft, selectedKey, select, issues, showIssues } = useBuilder()
  const reveal = useRevealOnFocus(id)
  const condition = draft.condition
  if (!condition) return null
  const isSelected = selectedKey === data.nodeKey
  const hasIssue = showIssues && issues.some((issue) => issue.key === data.nodeKey)

  return (
    <div className={`${styles.condition} ${isSelected ? styles.selected : ''} ${hasIssue ? styles.invalid : ''}`} onFocus={reveal}>
      <Handle type="target" position={Position.Left} isConnectable={false} className={styles.handle} />
      <Button className={`${styles.main} nodrag nopan`} aria-pressed={isSelected} onPress={() => select(data.nodeKey)}>
        <span className={styles.text}>
          <span className={styles.conditionKind}>{t('builder.node.condition')} · {data.nodeKey}</span>
          <span className={styles.name}>
            {condition.ref
              ? t('builder.canvas.conditionSummary', {
                  ref: condition.ref,
                  operator: t(`builder.operators.${condition.operator}`),
                  value: condition.value ?? '',
                })
              : t('builder.canvas.conditionEmpty')}
          </span>
          {hasIssue && <span className={styles.issue}>{t('builder.node.hasIssue')}</span>}
        </span>
      </Button>
      <Handle id="then" type="source" position={Position.Top} isConnectable={false} className={styles.handle} />
      <Handle id="else" type="source" position={Position.Bottom} isConnectable={false} className={styles.handle} />
    </div>
  )
}
