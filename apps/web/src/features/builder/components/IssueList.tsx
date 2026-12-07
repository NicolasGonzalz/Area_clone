import { Button } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useBuilder } from '../model/builderContext'
import { issueMessage } from '../model/labels'
import styles from './IssueList.module.css'

export default function IssueList() {
  const { t } = useTranslation()
  const { issues, showIssues, select } = useBuilder()
  if (!showIssues || issues.length === 0) return null

  return (
    <div role="alert" className={styles.box}>
      <p className={styles.title}>{t('builder.issues.title', { count: issues.length })}</p>
      <ul className={styles.list}>
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${issue.key}-${issue.field}-${index}`}>
            {issue.key ? (
              <Button className={styles.link} onPress={() => select(issue.key ?? null)}>
                {issueMessage(issue, t)}
              </Button>
            ) : (
              issueMessage(issue, t)
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
