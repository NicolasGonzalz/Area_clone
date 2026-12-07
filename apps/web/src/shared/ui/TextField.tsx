import { FieldError, Input, Label, Text, TextArea, TextField as AriaTextField } from 'react-aria-components'
import type { TextFieldProps as AriaProps, ValidationResult } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import styles from './TextField.module.css'

type Props = AriaProps & {
  label: string
  description?: string
  multiline?: boolean
}

function errorMessage({ validationDetails, validationErrors }: ValidationResult, type: string | undefined, t: TFunction) {
  if (validationDetails.valueMissing) return t('validation.required')
  if (validationDetails.typeMismatch) return type === 'email' ? t('validation.email') : t('validation.format')
  return validationErrors.join(' ')
}

export default function TextField({ label, description, multiline = false, ...props }: Props) {
  const { t } = useTranslation()

  return (
    <AriaTextField className={styles.field} {...props}>
      <Label className={styles.label}>{label}</Label>
      {multiline ? <TextArea className={`${styles.input} ${styles.textarea}`} /> : <Input className={styles.input} />}
      {description && <Text slot="description" className={styles.description}>{description}</Text>}
      <FieldError className={styles.error}>
        {(validation) => errorMessage(validation, props.type, t)}
      </FieldError>
    </AriaTextField>
  )
}
