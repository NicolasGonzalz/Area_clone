import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import TextField from '../../../shared/ui/TextField'
import { findNode, localized } from '../../../shared/catalog/useCatalog'
import { useBuilder } from '../model/builderContext'
import { issueMessage } from '../model/labels'
import { availableReferences } from '../model/references'
import ValueChips from './ValueChips'
import styles from './Panel.module.css'

type ParamSchema = {
  required?: string[]
  properties?: Record<string, { type?: string; description?: string }>
}

type Props = {
  nodeKey: string
  service: string
  type: string
  config: Record<string, unknown>
}

const longTextField = /message|body|content|text/

export default function NodeForm({ nodeKey, service, type, config }: Props) {
  const { t, i18n } = useTranslation()
  const { draft, dispatch, catalog, issues, showIssues } = useBuilder()
  const [activeField, setActiveField] = useState<string | null>(null)
  const node = findNode(catalog, service, type)
  const schema = (node?.params ?? {}) as ParamSchema
  const fields = Object.entries(schema.properties ?? {})
  const references = availableReferences(draft, catalog, nodeKey)

  const setValue = (field: string, value: string, fieldType?: string) => {
    const parsed = fieldType === 'number' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value
    dispatch({ type: 'setConfig', key: nodeKey, field, value: parsed })
  }

  const insert = (path: string) => {
    if (!activeField) return
    const current = String(config[activeField] ?? '')
    const separator = current && !current.endsWith(' ') ? ' ' : ''
    setValue(activeField, `${current}${separator}{{ ${path} }}`)
  }

  const fieldError = (field: string) =>
    showIssues
      ? issues.filter((issue) => issue.key === nodeKey && issue.field === field).map((issue) => issueMessage(issue, t)).join(' ')
      : ''

  const label = (field: string, description?: string) => description ?? field

  return (
    <div className={styles.form}>
      {node && <p className={styles.description}>{localized(node.description, i18n.language)}</p>}
      {fields.length === 0 && <p className={styles.description}>{t('builder.panel.noParams')}</p>}
      {fields.map(([field, property]) => (
        <TextField
          key={`${nodeKey}.${field}`}
          label={label(field, property.description)}
          multiline={longTextField.test(field)}
          isRequired={schema.required?.includes(field)}
          validationBehavior="aria"
          isInvalid={Boolean(fieldError(field))}
          validate={() => fieldError(field) || null}
          value={String(config[field] ?? '')}
          onChange={(value) => setValue(field, value, property.type)}
          onFocus={() => setActiveField(field)}
        />
      ))}
      <ValueChips
        references={references}
        targetLabel={activeField ? label(activeField, schema.properties?.[activeField]?.description) : null}
        onInsert={insert}
      />
    </div>
  )
}
