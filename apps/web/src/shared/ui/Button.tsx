import { Button as AriaButton } from 'react-aria-components'
import type { ButtonProps } from 'react-aria-components'
import styles from './Button.module.css'

type Props = ButtonProps & {
  variant?: 'primary' | 'outline' | 'danger'
  size?: 'md' | 'sm'
}

export default function Button({ variant = 'primary', size = 'md', ...props }: Props) {
  return <AriaButton className={`${styles.button} ${styles[variant]} ${styles[size]}`} {...props} />
}
