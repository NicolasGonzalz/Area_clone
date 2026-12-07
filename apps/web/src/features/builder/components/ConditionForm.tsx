import { useTranslation } from 'react-i18next'
import Select from '../../../shared/ui/Select'
import TextField from '../../../shared/ui/TextField'
import { localized } from '../../../shared/catalog/useCatalog'
import { useBuilder } from '../model/builderContext'
import type { Condition, Operator } from '../model/draft'
import { issueMessage } from '../model/labels'
import { availableReferences } from '../model/references'
import styles from './Panel.module.css'

const operators: Operator[] = ['equals', 'contains', 'greater_than', 'exists']

type Props = {
  condition: Condition
}

export default function ConditionForm({ condition }: Props) {
  const { t, i18n } = useTranslation()
  const { draft, dispatch, catalog, issues, showIssues } = useBuilder()
  const references = availableReferences(draft, catalog, condition.key)

  const errorFor = (field: string) =>
    showIssues
      ? issues.filter((issue) => issue.key === condition.key && issue.field === field).map((issue) => issueMessage(issue, t)).join(' ')
      : ''

  return (
    <div className={styles.form}>
      <p className={styles.description}>{t('builder.panel.conditionHelp')}</p>
      <Select
        label={t('builder.panel.conditionRef')}
        placeholder={t('builder.panel.choose')}
        options={references.map((reference) => ({
          id: reference.path,
          label: `${reference.path} - ${localized(reference.description, i18n.language)}`,
        }))}
        selectedKey={condition.ref || null}
        errorMessage={errorFor('ref') || undefined}
        onSelect={(ref) => dispatch({ type: 'updateCondition', patch: { ref } })}
      />
      <Select
        label={t('builder.panel.conditionOperator')}
        placeholder={t('builder.panel.choose')}
        options={operators.map((operator) => ({ id: operator, label: t(`builder.operators.${operator}`) }))}
        selectedKey={condition.operator}
        onSelect={(operator) => dispatch({ type: 'updateCondition', patch: { operator: operator as Operator } })}
      />
      {condition.operator !== 'exists' && (
        <TextField
          label={t('builder.panel.conditionValue')}
          validationBehavior="aria"
          isInvalid={Boolean(errorFor('value'))}
          validate={() => errorFor('value') || null}
          value={condition.value ?? ''}
          onChange={(value) => dispatch({ type: 'updateCondition', patch: { value } })}
        />
      )}
    </div>
  )
}
