import WorkflowPreview from './WorkflowPreview'
import styles from './BrandPanel.module.css'

type Props = {
  title: string
  subtitle: string
}

export default function BrandPanel({ title, subtitle }: Props) {
  return (
    <section className={styles.panel}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.subtitle}>{subtitle}</p>
      <WorkflowPreview />
    </section>
  )
}
