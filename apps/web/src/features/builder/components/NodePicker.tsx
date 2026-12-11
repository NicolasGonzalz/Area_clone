import { useRef, useState } from 'react'
import { Button, Input, Label, SearchField } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { localized } from '../../../shared/catalog/useCatalog'
import type { CatalogService } from '../../../shared/catalog/useCatalog'
import { useBuilder } from '../model/builderContext'
import { nextKey } from '../model/draft'
import { useFocusOnChange } from '../hooks/useFocusOnChange'
import ServiceIcon from '../../../shared/catalog/ServiceIcon'
import type { PickerTarget } from '../model/builderContext'
import styles from './NodePicker.module.css'

type Props = {
  target: PickerTarget
}

export default function NodePicker({ target }: Props) {
  const { t, i18n } = useTranslation()
  const { draft, catalog, dispatch, select, closePicker, announce } = useBuilder()
  const [search, setSearch] = useState('')
  const [serviceId, setServiceId] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const kind = target === 'trigger' ? 'actions' : 'reactions'
  const name = (service: CatalogService) => localized(service.name, i18n.language)
  const services = (catalog?.services ?? []).filter((service) => service[kind].length > 0)
  const visible = services.filter((service) => name(service).toLowerCase().includes(search.trim().toLowerCase()))
  const service = services.find((item) => item.id === serviceId)
  useFocusOnChange(serviceId ?? '', () => (serviceId ? document.getElementById('picker-service-title')?.focus() : searchRef.current?.focus()))

  const pick = (nodeType: string, label: string) => {
    if (!service) return
    if (target === 'trigger') {
      dispatch({ type: 'setTrigger', service: service.id, nodeType })
      select('trigger')
      announce(t('builder.announce.trigger', { label }))
    } else {
      const key = nextKey(draft)
      dispatch({ type: 'addReaction', location: target, service: service.id, nodeType })
      select(key)
      announce(t('builder.announce.added', { label, location: t(`builder.locations.${target}`) }))
    }
  }

  const addCondition = () => {
    const key = nextKey(draft)
    dispatch({ type: 'addCondition' })
    select(key)
    announce(t('builder.announce.condition'))
  }

  return (
    <div className={styles.picker}>
      <div className={styles.header}>
        <h2 id="panel-title" tabIndex={-1} className={styles.title}>
          {target === 'trigger' ? t('builder.picker.triggerTitle') : t('builder.picker.reactionTitle', { location: t(`builder.locations.${target}`) })}
        </h2>
        <Button className={styles.close} onPress={closePicker}>{t('builder.picker.close')}</Button>
      </div>

      {service ? (
        <>
          <Button className={styles.back} onPress={() => setServiceId(null)}>{t('builder.picker.allServices')}</Button>
          <h3 id="picker-service-title" tabIndex={-1} className={styles.serviceTitle}>{name(service)}</h3>
          <ul className={styles.list}>
            {service[kind].map((node) => (
              <li key={node.type}>
                <Button className={styles.item} onPress={() => pick(node.type, localized(node.name, i18n.language))}>
                  <span className={styles.itemName}>{localized(node.name, i18n.language)}</span>
                  <span className={styles.itemDescription}>{localized(node.description, i18n.language)}</span>
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <SearchField value={search} onChange={setSearch} className={styles.search}>
            <Label className={styles.srOnly}>{t('builder.picker.search')}</Label>
            <Input ref={searchRef} className={styles.searchInput} placeholder={t('builder.picker.search')} />
          </SearchField>
          {target === 'steps' && !draft.condition && (
            <Button className={`${styles.item} ${styles.condition}`} onPress={addCondition}>
              <span className={styles.itemName}>{t('builder.picker.condition')}</span>
              <span className={styles.itemDescription}>{t('builder.panel.conditionHelp')}</span>
            </Button>
          )}
          <h3 className={styles.serviceTitle}>{t('builder.picker.services', { count: visible.length })}</h3>
          <ul className={styles.list}>
            {visible.map((item) => (
              <li key={item.id}>
                <Button className={styles.item} onPress={() => setServiceId(item.id)}>
                  <span className={styles.row}>
                    <ServiceIcon serviceId={item.id} name={name(item)} />
                    <span className={styles.itemName}>{name(item)}</span>
                  </span>
                  <span className={styles.itemDescription}>{t(`builder.picker.${kind}Count`, { count: item[kind].length })}</span>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
