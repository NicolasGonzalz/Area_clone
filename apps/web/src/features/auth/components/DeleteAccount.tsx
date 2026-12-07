import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import ConfirmDialog from '../../../shared/ui/ConfirmDialog'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { paths } from '../../../app/paths'
import { useDeleteAccount } from '../api/useDeleteAccount'

export default function DeleteAccount() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const deleteMutation = useDeleteAccount()

  return (
    <ConfirmDialog
      triggerLabel={t('settings.deleteAccount.open')}
      title={t('settings.deleteAccount.title')}
      message={t('settings.deleteAccount.warning')}
      confirmLabel={t('settings.deleteAccount.confirm')}
      cancelLabel={t('settings.deleteAccount.cancel')}
      isPending={deleteMutation.isPending}
      error={deleteMutation.error ? apiErrorMessage(deleteMutation.error, t) : undefined}
      onConfirm={() => deleteMutation.mutate(undefined, { onSuccess: () => navigate(paths.login, { replace: true }) })}
    />
  )
}
