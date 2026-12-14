import { Handle, Position } from '@xyflow/react'
import type { Node, NodeProps } from '@xyflow/react'
import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useBuilder } from '../../model/builderContext'
import { useRevealOnFocus } from '../../hooks/useRevealOnFocus'
import type { AddNodeData } from '../../model/layout'
import { Plus } from './icons'
import styles from './FlowNodes.module.css'

export default function AddNode({ id, data }: NodeProps<Node<AddNodeData, 'add'>>) {
  const { t } = useTranslation()
  const { picker, openPicker } = useBuilder()
  const reveal = useRevealOnFocus(id)
  const isTrigger = data.location === 'trigger'
  const label = isTrigger ? t('builder.canvas.chooseTrigger') : t('builder.canvas.addHere', { location: t(`builder.locations.${data.location}`) })

  return (
    <div className={styles.addWrapper} onFocus={reveal}>
      {!isTrigger && <Handle type="target" position={Position.Left} isConnectable={false} className={styles.handle} />}
      <Button
        className={`${isTrigger ? styles.addTrigger : styles.add} ${picker === data.location ? styles.addActive : ''} nodrag nopan`}
        aria-pressed={picker === data.location}
        aria-label={label}
        onPress={() => openPicker(data.location)}
      >
        <Plus />
        {isTrigger && <span>{label}</span>}
      </Button>
      <Handle type="source" position={Position.Right} isConnectable={false} className={styles.handle} />
    </div>
  )
}
