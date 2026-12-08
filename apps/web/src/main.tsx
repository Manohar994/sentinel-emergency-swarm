import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { initialLang, setLang } from "./lib/i18n";
import { applyTheme, initialTheme } from "./lib/theme";

applyTheme(initialTheme());
setLang(initialLang());

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
