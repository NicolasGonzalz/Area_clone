import { useTranslation } from 'react-i18next'
import MessageLayout from '../shared/layouts/MessageLayout'
import { paths } from './paths'

export default function ErrorPage() {
  const { t } = useTranslation()

  return (
    <MessageLayout
      pageTitle={t('error.pageTitle')}
      title={t('error.title')}
      text={t('error.text')}
      linkLabel={t('common.backToLogin')}
      linkHref={paths.login}
    />
  )
}
