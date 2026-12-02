import type { ReactNode } from 'react'
import { CheckboxButton, CheckboxField, FieldError, Text } from 'react-aria-components'
import type { CheckboxFieldProps } from 'react-aria-components'
import styles from './Checkbox.module.css'

type Props = Omit<CheckboxFieldProps, 'children'> & {
  label: string
  description?: ReactNode
  requiredMessage: string
}

export default function Checkbox({ label, description, requiredMessage, ...props }: Props) {
  return (
    <CheckboxField className={styles.field} {...props}>
      <CheckboxButton className={styles.checkbox}>
        <span className={styles.box} aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M3 8.5 6.5 12 13 4.5" />
          </svg>
        </span>
        {label}
      </CheckboxButton>
      {description && <Text slot="description" className={styles.description}>{description}</Text>}
      <FieldError className={styles.error}>{requiredMessage}</FieldError>
    </CheckboxField>
  )
}
