import { useState } from 'react'
import type { FormEvent } from 'react'
import { Form, Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import TextField from '../../../shared/ui/TextField'
import Button from '../../../shared/ui/Button'
import Checkbox from '../../../shared/ui/Checkbox'
import { ApiError } from '../../../shared/api/client'
import { apiErrorMessage, fieldErrors } from '../../../shared/api/errorMessage'
import { useRetryBlock } from '../../../shared/lib/useRetryBlock'
import { paths } from '../../../app/paths'
import { useRegister } from '../api/useRegister'
import ResendVerification from './ResendVerification'
import styles from './RegisterForm.module.css'

const passwordMinLength = 12
const passwordMaxLength = 128

function registerErrorMessage(error: Error, t: TFunction) {
  if (error instanceof ApiError && error.status === 409) return t('auth.register.conflict')
  return apiErrorMessage(error, t)
}

type Props = {
  acceptedTerms: boolean
  onAcceptedTermsChange: (accepted: boolean) => void
}

export default function RegisterForm({ acceptedTerms, onAcceptedTermsChange }: Props) {
  const { t } = useTranslation()
  const registerMutation = useRegister()
  const [password, setPassword] = useState('')
  const { isBlocked, blockAfter } = useRetryBlock()

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (registerMutation.isPending) return
    const data = new FormData(event.currentTarget)
    registerMutation.mutate(
      {
        email: String(data.get('email')),
        password: String(data.get('password')),
        accepted_terms: true,
      },
      { onError: blockAfter },
    )
  }

  if (registerMutation.isSuccess) {
    return (
      <>
        <div role="status" className={styles.success}>
          <p>{t('auth.register.success', { email: registerMutation.variables.email })}</p>
          <Link href={paths.login} className={styles.link}>{t('common.backToLogin')}</Link>
        </div>
        <ResendVerification email={registerMutation.variables.email} />
      </>
    )
  }

  return (
    <Form className={styles.form} onSubmit={onSubmit} validationErrors={fieldErrors(registerMutation.error, t)}>
      {registerMutation.error && (
        <p role="alert" className={styles.error}>
          {registerErrorMessage(registerMutation.error, t)}
        </p>
      )}
      <TextField label={t('auth.register.email')} name="email" type="email" autoComplete="email" isRequired />
      <TextField
        label={t('auth.register.password')}
        description={t('auth.register.passwordHint', { min: passwordMinLength })}
        name="password"
        type="password"
        autoComplete="new-password"
        isRequired
        maxLength={passwordMaxLength}
        value={password}
        onChange={setPassword}
        validate={(value) => (value.length < passwordMinLength ? t('validation.tooShort', { min: passwordMinLength }) : null)}
      />
      <TextField
        label={t('auth.register.confirmPassword')}
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        isRequired
        validate={(value) => (value !== password ? t('validation.passwordMismatch') : null)}
      />
      <Checkbox
        name="acceptedTerms"
        isRequired
        isSelected={acceptedTerms}
        onChange={onAcceptedTermsChange}
        label={t('auth.register.acceptTerms')}
        requiredMessage={t('auth.register.acceptTermsRequired')}
        description={
          <>
            <Link href={paths.terms} className={styles.link}>{t('footer.terms')}</Link>
            {' · '}
            <Link href={paths.privacy} className={styles.link}>{t('footer.privacy')}</Link>
          </>
        }
      />
      <Button type="submit" isPending={registerMutation.isPending} isDisabled={isBlocked}>
        {t('auth.register.submit')}
      </Button>
    </Form>
  )
}
