import { createRoot } from "react-dom/client";
import "./style.css";
import { App } from "./App";
import "./shell.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
