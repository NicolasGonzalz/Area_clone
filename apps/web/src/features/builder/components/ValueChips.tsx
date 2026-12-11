import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { localized } from '../../../shared/catalog/useCatalog'
import type { ReferenceOption } from '../model/references'
import styles from './ValueChips.module.css'

type Props = {
  references: ReferenceOption[]
  targetLabel: string | null
  onInsert: (path: string) => void
}

export default function ValueChips({ references, targetLabel, onInsert }: Props) {
  const { t, i18n } = useTranslation()
  if (references.length === 0) return null

  return (
    <section className={styles.block} aria-labelledby="value-chips-title">
      <h3 id="value-chips-title" className={styles.title}>{t('builder.panel.values')}</h3>
      <ul className={styles.list}>
        {references.map((reference) => (
          <li key={reference.path}>
            <Button
              className={styles.chip}
              isDisabled={!targetLabel}
              onPress={() => onInsert(reference.path)}
              aria-label={targetLabel ? t('builder.panel.insertValue', { path: reference.path, field: targetLabel }) : t('builder.panel.insertValueNoField', { path: reference.path })}
            >
              <code>{reference.path}</code>
            </Button>
            <span className={styles.srOnly}>{localized(reference.description, i18n.language)}</span>
          </li>
        ))}
      </ul>
      <p className={styles.help}>
        {targetLabel ? t('builder.panel.valuesHelp', { field: targetLabel }) : t('builder.panel.valuesPickField')}
      </p>
    </section>
  )
}
