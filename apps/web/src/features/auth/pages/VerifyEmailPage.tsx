import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useSearchParams } from 'react-router'
import MessageLayout from '../../../shared/layouts/MessageLayout'
import { ApiError } from '../../../shared/api/client'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { paths } from '../../../app/paths'
import { useVerifyEmail } from '../api/useVerifyEmail'
import ResendVerification from '../components/ResendVerification'

function verifyErrorMessage(error: Error, t: TFunction) {
  if (error instanceof ApiError && [400, 422].includes(error.status)) return t('auth.verifyEmail.invalidLink')
  return apiErrorMessage(error, t)
}

export default function VerifyEmailPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')
  const verifyMutation = useVerifyEmail()
  const { mutate } = verifyMutation
  const sentToken = useRef<string | null>(null)

  useEffect(() => {
    if (!token || sentToken.current === token) return
    sentToken.current = token
    mutate({ token })
  }, [token, mutate])

  const text = !token
    ? t('auth.verifyEmail.missingToken')
    : verifyMutation.isSuccess
      ? t('auth.verifyEmail.success')
      : verifyMutation.error
        ? verifyErrorMessage(verifyMutation.error, t)
        : t('auth.verifyEmail.pending')

  return (
    <MessageLayout
      pageTitle={t('auth.verifyEmail.pageTitle')}
      title={t('auth.verifyEmail.title')}
      text={text}
      isLive
      linkLabel={t('common.backToLogin')}
      linkHref={paths.login}
    >
      {(!token || verifyMutation.error) && <ResendVerification />}
    </MessageLayout>
  )
}
