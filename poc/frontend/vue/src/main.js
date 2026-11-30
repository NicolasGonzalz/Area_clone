import { createApp } from "vue";
import { i18n } from "./i18n.js";
import App from "./App.vue";
import UnsafeControl from "./UnsafeControl.vue";

const isControl = new URLSearchParams(location.search).get("control") === "unsafe";

createApp(isControl ? UnsafeControl : App).use(i18n).mount("#app");
