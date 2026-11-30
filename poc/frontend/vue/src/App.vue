<script setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { initialWorkflows } from "../../shared/workflows.js";
import { languages } from "../../shared/languages.js";

const { t, locale } = useI18n();
const workflows = ref([...initialWorkflows]);
const name = ref("");
const showError = ref(false);

function addWorkflow() {
  const trimmed = name.value.trim();
  if (trimmed === "") {
    showError.value = true;
    return;
  }
  workflows.value.push(trimmed);
  name.value = "";
  showError.value = false;
}
</script>

<template>
  <main>
    <h1>{{ t("title") }}</h1>
    <label for="lang">{{ t("language") }}</label>
    <select id="lang" v-model="locale">
      <option v-for="(label, code) in languages" :key="code" :value="code">{{ label }}</option>
    </select>
    <form novalidate @submit.prevent="addWorkflow">
      <label for="name">{{ t("nameLabel") }}</label>
      <input
        id="name"
        v-model="name"
        :aria-invalid="showError"
        :aria-describedby="showError ? 'name-error' : undefined"
      />
      <p v-if="showError" id="name-error" role="alert">{{ t("nameRequired") }}</p>
      <button type="submit">{{ t("add") }}</button>
    </form>
    <h2 id="list-title">{{ t("listTitle") }}</h2>
    <ul aria-labelledby="list-title">
      <li v-for="(workflow, index) in workflows" :key="index">{{ workflow }}</li>
    </ul>
  </main>
</template>
