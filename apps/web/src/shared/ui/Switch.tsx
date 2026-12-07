import { Switch as AriaSwitch } from 'react-aria-components'
import type { SwitchProps } from 'react-aria-components'
import styles from './Switch.module.css'

type Props = Omit<SwitchProps, 'children'> & {
  label: string
}

export default function Switch({ label, ...props }: Props) {
  return (
    <AriaSwitch className={styles.switch} {...props}>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
      <span className={styles.label}>{label}</span>
    </AriaSwitch>
  )
}
