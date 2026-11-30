import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./i18n.js";
import App from "./App.jsx";
import UnsafeControl from "./UnsafeControl.jsx";

const isControl = new URLSearchParams(location.search).get("control") === "unsafe";

createRoot(document.getElementById("root")).render(
  <StrictMode>{isControl ? <UnsafeControl /> : <App />}</StrictMode>,
);
