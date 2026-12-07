import { Button, FieldError, Label, ListBox, ListBoxItem, Popover, Select as AriaSelect, SelectValue } from 'react-aria-components'
import type { Key, SelectProps } from 'react-aria-components'
import styles from './Select.module.css'

export type SelectOption = {
  id: string
  label: string
}

type Props = Omit<SelectProps<SelectOption>, 'children' | 'items'> & {
  label: string
  options: SelectOption[]
  placeholder: string
  errorMessage?: string
  onSelect: (id: string) => void
}

export default function Select({ label, options, placeholder, errorMessage, onSelect, ...props }: Props) {
  const onSelectionChange = (key: Key | null) => {
    if (key !== null) onSelect(String(key))
  }

  return (
    <AriaSelect
      className={styles.field}
      placeholder={placeholder}
      isInvalid={Boolean(errorMessage)}
      onSelectionChange={onSelectionChange}
      {...props}
    >
      <Label className={styles.label}>{label}</Label>
      <Button className={styles.button}>
        <SelectValue className={styles.value} />
        <span aria-hidden="true">▾</span>
      </Button>
      <FieldError className={styles.error}>{errorMessage}</FieldError>
      <Popover className={styles.popover}>
        <ListBox className={styles.list} items={options}>
          {(option) => (
            <ListBoxItem className={styles.option} id={option.id} textValue={option.label}>
              {option.label}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  )
}
