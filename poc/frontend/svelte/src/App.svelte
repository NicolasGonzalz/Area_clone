<script>
  import { _, locale } from "svelte-i18n";
  import { initialWorkflows } from "../../shared/workflows.js";
  import { languages } from "../../shared/languages.js";

  let workflows = $state([...initialWorkflows]);
  let name = $state("");
  let showError = $state(false);

  function addWorkflow(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      showError = true;
      return;
    }
    workflows.push(trimmed);
    name = "";
    showError = false;
  }
</script>

<main>
  <h1>{$_("title")}</h1>
  <label for="lang">{$_("language")}</label>
  <select id="lang" bind:value={$locale}>
    {#each Object.entries(languages) as [code, label] (code)}
      <option value={code}>{label}</option>
    {/each}
  </select>
  <form novalidate onsubmit={addWorkflow}>
    <label for="name">{$_("nameLabel")}</label>
    <input
      id="name"
      bind:value={name}
      aria-invalid={showError}
      aria-describedby={showError ? "name-error" : undefined}
    />
    {#if showError}
      <p id="name-error" role="alert">{$_("nameRequired")}</p>
    {/if}
    <button type="submit">{$_("add")}</button>
  </form>
  <h2 id="list-title">{$_("listTitle")}</h2>
  <ul aria-labelledby="list-title">
    {#each workflows as workflow, index (index)}
      <li>{workflow}</li>
    {/each}
  </ul>
</main>
