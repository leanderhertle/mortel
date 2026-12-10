import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { CaptureWindow } from "./capture/CaptureWindow";
import { SettingsProvider } from "./lib/settings";
import "./styles.css";

const isCapture = new URLSearchParams(location.search).get("fenster") === "erfassen";
if (isCapture) document.documentElement.classList.add("capture");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SettingsProvider>{isCapture ? <CaptureWindow /> : <App />}</SettingsProvider>
  </StrictMode>,
);
