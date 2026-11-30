import { watch } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../../shared/locales/fr.json";
import en from "../../shared/locales/en.json";

export const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr, en } });

watch(i18n.global.locale, (language) => {
  document.documentElement.lang = language;
});
