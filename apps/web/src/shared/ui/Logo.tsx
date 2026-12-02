import styles from './Logo.module.css'

export default function Logo() {
  return (
    <span className={styles.logo}>
      <span className={styles.icon} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M8.5 7.5 L15.5 16.5" />
        </svg>
      </span>
      <span className={styles.name}>AREA</span>
    </span>
  )
}
