import type { Selection } from 'react-aria-components'
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { languages } from '../i18n'
import styles from './LanguageSwitch.module.css'

export default function LanguageSwitch() {
  const { t, i18n } = useTranslation()

  const onChange = (keys: Selection) => {
    const [lang] = keys as Set<string>
    if (lang) i18n.changeLanguage(lang)
  }

  return (
    <ToggleButtonGroup
      aria-label={t('common.language')}
      className={styles.group}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[i18n.resolvedLanguage ?? 'fr']}
      onSelectionChange={onChange}
    >
      {languages.map((lang) => (
        <ToggleButton key={lang} id={lang} className={styles.button} lang={lang}>
          {lang.toUpperCase()}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
