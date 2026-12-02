import { useState } from 'react'
import type { FormEvent } from 'react'
import { Form } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useNavigate } from 'react-router'
import TextField from '../../../shared/ui/TextField'
import Button from '../../../shared/ui/Button'
import { ApiError } from '../../../shared/api/client'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { paths } from '../../../app/paths'
import { useLogin } from '../api/useLogin'
import styles from './LoginForm.module.css'

function loginErrorMessage(error: Error, t: TFunction) {
  if (error instanceof ApiError && error.status === 401) return t('auth.login.invalidCredentials')
  return apiErrorMessage(error, t)
}

export default function LoginForm() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const loginMutation = useLogin()
  const [isBlocked, setBlocked] = useState(false)

  const blockFor = (seconds: number) => {
    setBlocked(true)
    setTimeout(() => setBlocked(false), seconds * 1000)
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loginMutation.isPending) return
    const data = new FormData(event.currentTarget)
    loginMutation.mutate(
      { username: String(data.get('username')), password: String(data.get('password')) },
      {
        onSuccess: () => navigate(paths.workflows),
        onError: (error) => {
          if (error instanceof ApiError && error.status === 429 && error.retryAfter) blockFor(error.retryAfter)
        },
      },
    )
  }

  return (
    <Form className={styles.form} onSubmit={onSubmit}>
      {loginMutation.error && (
        <p role="alert" className={styles.error}>
          {loginErrorMessage(loginMutation.error, t)}
        </p>
      )}
      <TextField label={t('auth.login.username')} name="username" autoComplete="username" isRequired />
      <TextField label={t('auth.login.password')} name="password" type="password" autoComplete="current-password" isRequired />
      <Button type="submit" isPending={loginMutation.isPending} isDisabled={isBlocked}>
        {t('auth.login.submit')}
      </Button>
    </Form>
  )
}
