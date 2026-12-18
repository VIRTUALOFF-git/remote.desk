import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ApiProvider, createApi } from "./api/ApiContext";
import { App } from "./App";
import "./index.css";
import { applyAccent, readAccent } from "./ui/accent";

applyAccent(readAccent());

const root = document.getElementById("root");
if (!root) throw new Error("Нет элемента #root в index.html");

// Настоящий remote-service или тестовые данные — по VITE_API (см. vite.config.ts).
createRoot(root).render(
  <StrictMode>
    <ApiProvider api={createApi()}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ApiProvider>
  </StrictMode>,
);
