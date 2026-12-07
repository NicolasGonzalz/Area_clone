import { useTranslation } from 'react-i18next'
import { themes, useTheme } from '../theme/theme'
import type { Theme } from '../theme/theme'
import SegmentedControl from './SegmentedControl'

export default function ThemeSwitch() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()

  return (
    <SegmentedControl
      label={t('settings.theme')}
      options={themes.map((id) => ({ id, label: t(`settings.themes.${id}`) }))}
      value={theme}
      onChange={(id) => setTheme(id as Theme)}
    />
  )
}
