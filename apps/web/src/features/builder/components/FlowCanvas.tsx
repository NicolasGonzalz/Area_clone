import { useMemo } from 'react'
import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../../shared/theme/theme'
import { useBuilder } from '../model/builderContext'
import { layoutDraft } from '../model/layout'
import AddNode from './nodes/AddNode'
import ConditionNode from './nodes/ConditionNode'
import StepNode from './nodes/StepNode'
import styles from './FlowCanvas.module.css'

const nodeTypes = { step: StepNode, condition: ConditionNode, add: AddNode }

export default function FlowCanvas() {
  const { t } = useTranslation()
  const { draft, select } = useBuilder()
  const { resolved } = useTheme()
  const layout = useMemo(() => layoutDraft(draft), [draft])
  const edges = layout.edges.map((edge) =>
    typeof edge.label === 'string' ? { ...edge, label: t(`builder.locations.${edge.label}`) } : edge,
  )

  return (
    <section className={styles.canvas} aria-labelledby="canvas-title">
      <h2 id="canvas-title" className={styles.srOnly}>{t('builder.canvas.title')}</h2>
      <p className={styles.srOnly}>{t('builder.canvas.keyboardHelp')}</p>
      <ReactFlow
        nodes={layout.nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        forceColorMode={resolved}
        onNodeClick={(_, node) => {
          if (node.type !== 'add') select(node.data.nodeKey as string)
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        fitView
        fitViewOptions={{ padding: 0.15, minZoom: 0.55, maxZoom: 1 }}
        minZoom={0.55}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{
          'controls.ariaLabel': t('builder.canvas.controls'),
          'controls.zoomIn.ariaLabel': t('builder.canvas.zoomIn'),
          'controls.zoomOut.ariaLabel': t('builder.canvas.zoomOut'),
          'controls.fitView.ariaLabel': t('builder.canvas.fitView'),
        }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </section>
  )
}
