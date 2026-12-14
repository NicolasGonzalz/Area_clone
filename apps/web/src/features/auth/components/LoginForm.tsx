import type { FormEvent } from 'react'
import { Form } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useNavigate } from 'react-router'
import TextField from '../../../shared/ui/TextField'
import Button from '../../../shared/ui/Button'
import { ApiError } from '../../../shared/api/client'
import { apiErrorMessage, fieldErrors } from '../../../shared/api/errorMessage'
import { useRetryBlock } from '../../../shared/lib/useRetryBlock'
import { paths } from '../../../app/paths'
import { useLogin } from '../api/useLogin'
import ResendVerification from './ResendVerification'
import styles from './LoginForm.module.css'

const isNotVerified = (error: Error | null) => error instanceof ApiError && error.code === 'email_not_verified'

function loginErrorMessage(error: Error, t: TFunction) {
  if (error instanceof ApiError && error.status === 401) return t('auth.login.invalidCredentials')
  if (isNotVerified(error)) return t('auth.login.emailNotVerified')
  return apiErrorMessage(error, t)
}

export default function LoginForm() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const loginMutation = useLogin()
  const { isBlocked, blockAfter } = useRetryBlock()

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loginMutation.isPending) return
    const data = new FormData(event.currentTarget)
    loginMutation.mutate(
      { email: String(data.get('email')), password: String(data.get('password')) },
      {
        onSuccess: () => navigate(paths.workflows),
        onError: blockAfter,
      },
    )
  }

  return (
    <>
      <Form className={styles.form} onSubmit={onSubmit} validationErrors={fieldErrors(loginMutation.error, t)}>
        {loginMutation.error && (
          <p role="alert" className={styles.error}>
            {loginErrorMessage(loginMutation.error, t)}
          </p>
        )}
        <TextField label={t('auth.login.email')} name="email" type="email" autoComplete="email" isRequired />
        <TextField label={t('auth.login.password')} name="password" type="password" autoComplete="current-password" isRequired />
        <Button type="submit" isPending={loginMutation.isPending} isDisabled={isBlocked}>
          {t('auth.login.submit')}
        </Button>
      </Form>
      {isNotVerified(loginMutation.error) && loginMutation.variables && <ResendVerification email={loginMutation.variables.email} />}
    </>
  )
}
