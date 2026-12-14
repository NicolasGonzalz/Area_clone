import type { FormEvent } from 'react'
import { Form } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import TextField from '../../../shared/ui/TextField'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { useRetryBlock } from '../../../shared/lib/useRetryBlock'
import { useResendVerification } from '../api/useResendVerification'
import styles from './ResendVerification.module.css'

type Props = {
  email?: string
}

export default function ResendVerification({ email }: Props) {
  const { t } = useTranslation()
  const resendMutation = useResendVerification()
  const { isBlocked, blockAfter } = useRetryBlock()

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (resendMutation.isPending) return
    const address = email ?? String(new FormData(event.currentTarget).get('email'))
    resendMutation.mutate({ email: address }, { onError: blockAfter })
  }

  return (
    <Form className={styles.form} onSubmit={onSubmit}>
      {!email && <TextField label={t('auth.resend.email')} name="email" type="email" autoComplete="email" isRequired />}
      <Button type="submit" variant="outline" isPending={resendMutation.isPending} isDisabled={isBlocked}>
        {t('auth.resend.submit')}
      </Button>
      <p role="status">
        {resendMutation.isSuccess && t('auth.resend.sent', { email: resendMutation.variables.email })}
      </p>
      {resendMutation.error && (
        <p role="alert" className={styles.error}>
          {apiErrorMessage(resendMutation.error, t)}
        </p>
      )}
    </Form>
  )
}
