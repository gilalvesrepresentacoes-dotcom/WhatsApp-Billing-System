import { createRoot } from "react-dom/client";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

setAuthTokenGetter(() => {
  return sessionStorage.getItem("cobrawhats_token");
});

createRoot(document.getElementById("root")!).render(<App />);
