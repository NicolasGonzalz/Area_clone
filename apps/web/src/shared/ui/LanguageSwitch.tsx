import { useTranslation } from 'react-i18next'
import { languages } from '../i18n'
import SegmentedControl from './SegmentedControl'

export default function LanguageSwitch() {
  const { t, i18n } = useTranslation()

  return (
    <SegmentedControl
      label={t('common.language')}
      options={languages.map((lang) => ({ id: lang, label: lang.toUpperCase(), lang }))}
      value={i18n.resolvedLanguage ?? 'fr'}
      onChange={(lang) => void i18n.changeLanguage(lang)}
    />
  )
}
