import { addMessages, init, locale } from "svelte-i18n";
import fr from "../../shared/locales/fr.json";
import en from "../../shared/locales/en.json";

addMessages("fr", fr);
addMessages("en", en);
init({ fallbackLocale: "fr", initialLocale: "fr" }); // fallbackLocale est obligatoire pour svelte-i18n

locale.subscribe((language) => {
  document.documentElement.lang = language;
});
