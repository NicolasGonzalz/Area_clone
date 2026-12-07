import { useTranslation } from 'react-i18next'
import { Navigate, Outlet } from 'react-router'
import { ApiError } from '../shared/api/client'
import { apiErrorMessage } from '../shared/api/errorMessage'
import { useMe } from '../features/auth/api/useMe'
import { paths } from './paths'

export default function RequireAuth() {
  const { t } = useTranslation()
  const meQuery = useMe()

  if (meQuery.error instanceof ApiError && meQuery.error.status === 401) return <Navigate to={paths.login} replace />
  if (meQuery.isPending) return <p role="status">{t('common.loading')}</p>
  if (meQuery.error) return <p role="alert">{apiErrorMessage(meQuery.error, t)}</p>
  return <Outlet />
}
