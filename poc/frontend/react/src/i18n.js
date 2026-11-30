import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import fr from "../../shared/locales/fr.json";
import en from "../../shared/locales/en.json";

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en } },
  lng: "fr",
  interpolation: { escapeValue: false }, // React échappe déjà à l'affichage
});

i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language;
});
