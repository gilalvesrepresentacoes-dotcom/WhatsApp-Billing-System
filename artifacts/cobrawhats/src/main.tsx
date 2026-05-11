import { createRoot } from "react-dom/client";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

setAuthTokenGetter(() => {
  const token = localStorage.getItem("cobrawhats_token");
  const expiry = localStorage.getItem("cobrawhats_token_expiry");
  if (!token || !expiry) return null;
  if (Date.now() > Number(expiry)) {
    localStorage.removeItem("cobrawhats_token");
    localStorage.removeItem("cobrawhats_token_expiry");
    return null;
  }
  return token;
});

createRoot(document.getElementById("root")!).render(<App />);
