import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import fr from './locales/fr.json'
import en from './locales/en.json'

export const languages = ['fr', 'en'] as const
const storageKey = 'area.lang'

function savedLanguage() {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && languages.includes(saved as never)) return saved
  } catch {
    return undefined
  }
  return navigator.language.startsWith('fr') ? 'fr' : 'en'
}

i18n.on('languageChanged', (lang) => {
  document.documentElement.lang = lang
  try {
    localStorage.setItem(storageKey, lang)
  } catch {
    return
  }
})

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en } },
  lng: savedLanguage(),
  fallbackLng: 'fr',
  supportedLngs: languages,
  interpolation: { escapeValue: false },
})

export default i18n
