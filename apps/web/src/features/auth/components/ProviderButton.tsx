import type { ReactNode } from 'react'
import Button from '../../../shared/ui/Button'
import { apiUrl } from '../../../shared/api/client'

type Props = {
  provider: 'google' | 'github'
  label: string
  icon: ReactNode
}

export default function ProviderButton({ provider, label, icon }: Props) {
  const onPress = () => {
    window.location.assign(apiUrl(`/auth/${provider}`))
  }

  return (
    <Button variant="outline" onPress={onPress}>
      {icon}
      {label}
    </Button>
  )
}
