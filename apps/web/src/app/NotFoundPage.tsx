import { useTranslation } from 'react-i18next'
import MessageLayout from '../shared/layouts/MessageLayout'
import { paths } from './paths'

export default function NotFoundPage() {
  const { t } = useTranslation()

  return (
    <MessageLayout
      pageTitle={t('notFound.pageTitle')}
      title={t('notFound.title')}
      text={t('notFound.text')}
      linkLabel={t('common.backToLogin')}
      linkHref={paths.login}
    />
  )
}
