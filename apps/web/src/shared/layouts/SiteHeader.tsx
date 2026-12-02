import Logo from '../ui/Logo'
import LanguageSwitch from '../ui/LanguageSwitch'
import styles from './SiteHeader.module.css'

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <Logo />
      <LanguageSwitch />
    </header>
  )
}
