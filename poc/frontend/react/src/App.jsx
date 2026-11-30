import { useState } from "react";
import { useTranslation } from "react-i18next";
import { initialWorkflows } from "../../shared/workflows.js";
import { languages } from "../../shared/languages.js";

export default function App() {
  const { t, i18n } = useTranslation();
  const [workflows, setWorkflows] = useState(initialWorkflows);
  const [name, setName] = useState("");
  const [showError, setShowError] = useState(false);

  function addWorkflow(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setShowError(true);
      return;
    }
    setWorkflows([...workflows, trimmed]);
    setName("");
    setShowError(false);
  }

  return (
    <main>
      <h1>{t("title")}</h1>
      <label htmlFor="lang">{t("language")}</label>
      <select id="lang" value={i18n.language} onChange={(event) => i18n.changeLanguage(event.target.value)}>
        {Object.entries(languages).map(([code, label]) => (
          <option key={code} value={code}>{label}</option>
        ))}
      </select>
      <form noValidate onSubmit={addWorkflow}>
        <label htmlFor="name">{t("nameLabel")}</label>
        <input
          id="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={showError}
          aria-describedby={showError ? "name-error" : undefined}
        />
        {showError && <p id="name-error" role="alert">{t("nameRequired")}</p>}
        <button type="submit">{t("add")}</button>
      </form>
      <h2 id="list-title">{t("listTitle")}</h2>
      <ul aria-labelledby="list-title">
        {workflows.map((workflow, index) => (
          <li key={index}>{workflow}</li>
        ))}
      </ul>
    </main>
  );
}
