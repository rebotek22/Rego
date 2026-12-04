import React from "react";
import { createRoot } from "react-dom/client";
import { RegoTopBar } from "./components/RegoTopBar";

const mount = document.getElementById("rego-topbar-root");
if (mount) {
  createRoot(mount).render(<RegoTopBar />);
}
