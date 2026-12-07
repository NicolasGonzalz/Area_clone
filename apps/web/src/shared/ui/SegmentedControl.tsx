import type { Selection } from 'react-aria-components'
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components'
import styles from './SegmentedControl.module.css'

export type SegmentOption = {
  id: string
  label: string
  lang?: string
}

type Props = {
  label: string
  options: SegmentOption[]
  value: string
  onChange: (id: string) => void
}

export default function SegmentedControl({ label, options, value, onChange }: Props) {
  const onSelectionChange = (keys: Selection) => {
    const [id] = keys as Set<string>
    if (id) onChange(id)
  }

  return (
    <ToggleButtonGroup
      aria-label={label}
      className={styles.group}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={onSelectionChange}
    >
      {options.map((option) => (
        <ToggleButton key={option.id} id={option.id} className={styles.button} lang={option.lang}>
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
