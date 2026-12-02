import { Button as AriaButton } from 'react-aria-components'
import type { ButtonProps } from 'react-aria-components'
import styles from './Button.module.css'

type Props = ButtonProps & {
  variant?: 'primary' | 'outline'
}

export default function Button({ variant = 'primary', ...props }: Props) {
  return <AriaButton className={`${styles.button} ${styles[variant]}`} {...props} />
}
