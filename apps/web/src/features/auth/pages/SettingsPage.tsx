import { Link, Tab, TabList, TabPanel, Tabs } from 'react-aria-components'
import type { Key } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import LanguageSwitch from '../../../shared/ui/LanguageSwitch'
import ThemeSwitch from '../../../shared/ui/ThemeSwitch'
import { paths } from '../../../app/paths'
import { useMe } from '../api/useMe'
import DeleteAccount from '../components/DeleteAccount'
import LogoutButton from '../components/LogoutButton'
import SettingsRow from '../components/SettingsRow'
import styles from './SettingsPage.module.css'

const tabs = ['account', 'appearance', 'privacy'] as const

export default function SettingsPage() {
  const { t, i18n } = useTranslation()
  const meQuery = useMe()
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const selectedTab = tabs.find((tab) => tab === requested) ?? 'account'
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' })

  usePageTitle(t('settings.pageTitle'))

  const onTabChange = (key: Key) => setSearchParams({ tab: String(key) }, { replace: true })

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('settings.title')}</h1>
      <Tabs selectedKey={selectedTab} onSelectionChange={onTabChange} className={styles.tabs}>
        <TabList aria-label={t('settings.tabsLabel')} className={styles.tabList}>
          {tabs.map((tab) => (
            <Tab key={tab} id={tab} className={styles.tab}>{t(`settings.tabs.${tab}`)}</Tab>
          ))}
        </TabList>

        <TabPanel id="account" className={styles.panel}>
          <SettingsRow title={t('settings.email')}>
            <span className={styles.value}>{meQuery.data?.email}</span>
          </SettingsRow>
          <SettingsRow title={t('settings.memberSince')}>
            <span className={styles.value}>{meQuery.data && date.format(new Date(meQuery.data.created_at))}</span>
          </SettingsRow>
          <SettingsRow title={t('settings.session')} description={t('settings.sessionHelp')}>
            <LogoutButton />
          </SettingsRow>
        </TabPanel>

        <TabPanel id="appearance" className={styles.panel}>
          <SettingsRow title={t('settings.language')} description={t('settings.languageHelp')}>
            <LanguageSwitch />
          </SettingsRow>
          <SettingsRow title={t('settings.theme')} description={t('settings.themeHelp')}>
            <ThemeSwitch />
          </SettingsRow>
        </TabPanel>

        <TabPanel id="privacy" className={styles.panel}>
          <SettingsRow title={t('settings.documents')} description={t('settings.documentsHelp')}>
            <span className={styles.links}>
              <Link href={paths.privacy} className={styles.link}>{t('footer.privacy')}</Link>
              <Link href={paths.terms} className={styles.link}>{t('footer.terms')}</Link>
            </span>
          </SettingsRow>
          <div className={styles.danger}>
            <SettingsRow title={t('settings.deleteAccount.heading')} description={t('settings.deleteAccount.text')}>
              <DeleteAccount />
            </SettingsRow>
          </div>
        </TabPanel>
      </Tabs>
    </section>
  )
}
