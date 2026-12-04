import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import Button from '../../../shared/ui/Button'
import { paths } from '../../../app/paths'
import { useLogout } from '../api/useLogout'

export default function LogoutButton() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const logoutMutation = useLogout()

  const onPress = () => {
    logoutMutation.mutate(undefined, { onSettled: () => navigate(paths.login, { replace: true }) })
  }

  return (
    <Button variant="outline" size="sm" isPending={logoutMutation.isPending} onPress={onPress}>
      {t('auth.logout')}
    </Button>
  )
}
