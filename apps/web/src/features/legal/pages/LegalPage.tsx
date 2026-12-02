import { useTranslation } from 'react-i18next'
import SiteHeader from '../../../shared/layouts/SiteHeader'
import SiteFooter from '../../../shared/layouts/SiteFooter'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import styles from './LegalPage.module.css'

type Props = {
  document: 'legalNotice' | 'privacy' | 'terms'
}

type Section = {
  title: string
  body: string
}

export default function LegalPage({ document }: Props) {
  const { t } = useTranslation()
  const sections = t(`legal.${document}.sections`, { returnObjects: true }) as unknown as Section[]

  usePageTitle(t(`legal.${document}.pageTitle`))

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <h1 className={styles.title}>{t(`legal.${document}.title`)}</h1>
        <p className={styles.updated}>{t('legal.updated')}</p>
        {sections.map((section) => (
          <section key={section.title} className={styles.section}>
            <h2 className={styles.sectionTitle}>{section.title}</h2>
            <p>{section.body}</p>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  )
}
