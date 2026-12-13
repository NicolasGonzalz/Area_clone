import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import MessageLayout from '../../../shared/layouts/MessageLayout'
import { paths } from '../../../app/paths'
import { authKeys } from '../api/useMe'

const knownErrors = ['access_denied', 'invalid_state', 'terms_not_accepted', 'email_taken', 'exchange_failed', 'provider_unreachable']

export default function AuthCallbackPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const error = searchParams.get('error')

  useEffect(() => {
    if (error) return
    void queryClient.invalidateQueries({ queryKey: authKeys.me })
    navigate(paths.workflows, { replace: true })
  }, [error, navigate, queryClient])

  const errorKey = error && knownErrors.includes(error) ? error : 'unknown'

  return (
    <MessageLayout
      pageTitle={t('auth.callback.pageTitle')}
      title={t('auth.callback.title')}
      text={error ? t(`auth.callback.errors.${errorKey}`) : t('auth.callback.pending')}
      isLive
      linkLabel={error === 'terms_not_accepted' ? t('auth.login.register') : t('common.backToLogin')}
      linkHref={error === 'terms_not_accepted' ? paths.register : paths.login}
    />
  )
}
