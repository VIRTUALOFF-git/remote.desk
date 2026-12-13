import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ApiProvider } from "./api/ApiContext";
import { createMockApi } from "./api/mockApi";
import { App } from "./App";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Нет элемента #root в index.html");

// Пока remote-service нет, консоль работает на тестовых данных.
createRoot(root).render(
  <StrictMode>
    <ApiProvider api={createMockApi()}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ApiProvider>
  </StrictMode>,
);
