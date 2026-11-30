import { mount } from "svelte";
import "./i18n.js";
import App from "./App.svelte";
import UnsafeControl from "./UnsafeControl.svelte";

const isControl = new URLSearchParams(location.search).get("control") === "unsafe";

mount(isControl ? UnsafeControl : App, { target: document.getElementById("app") });
