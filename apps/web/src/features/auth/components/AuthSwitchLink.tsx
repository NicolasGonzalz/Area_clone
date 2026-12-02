import { Link } from 'react-aria-components'
import styles from './AuthSwitchLink.module.css'

type Props = {
  text: string
  linkLabel: string
  href: string
}

export default function AuthSwitchLink({ text, linkLabel, href }: Props) {
  return (
    <p className={styles.text}>
      {text}{' '}
      <Link href={href} className={styles.link}>{linkLabel}</Link>
    </p>
  )
}
