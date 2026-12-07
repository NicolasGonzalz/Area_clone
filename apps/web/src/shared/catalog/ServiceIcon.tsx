import { brandIcons } from './brandIcons'
import styles from './ServiceIcon.module.css'

const weatherPath = 'M6.5 19a4.5 4.5 0 0 1-.42-8.98 6 6 0 0 1 11.6 1.48A3.75 3.75 0 0 1 17.25 19H6.5Z'

type Props = {
  serviceId: string
  name: string
  size?: 'md' | 'lg'
}

function initials(name: string) {
  return name
    .split(/[\s_-]+/)
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export default function ServiceIcon({ serviceId, name, size = 'md' }: Props) {
  const brand = brandIcons[serviceId]
  const className = `${styles.icon} ${styles[size]}`

  if (brand) {
    return (
      <span className={className} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill={`#${brand.hex}`}>
          <path d={brand.path} />
        </svg>
      </span>
    )
  }

  if (serviceId === 'weather') {
    return (
      <span className={className} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d={weatherPath} />
        </svg>
      </span>
    )
  }

  return <span className={`${className} ${styles.initials}`} aria-hidden="true">{initials(name)}</span>
}
