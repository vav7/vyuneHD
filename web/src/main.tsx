import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { queryClient } from "./lib/queryClient";


const root = document.getElementById("root");
if (!root) throw new Error("VYUNE: #root is missing from the document");

/** A deploy removes old chunk files; a tab opened before it then fails to load a lazy page. Reload once, quietly. */
function recoverFromStaleChunks() {
  const reload = () => {
    if (sessionStorage.getItem("vy-reloaded")) return;
    sessionStorage.setItem("vy-reloaded", "1");
    location.reload();
  };
  window.addEventListener("unhandledrejection", (e) => {
    if (
      /dynamically imported module|Importing a module script failed|Loading chunk/i.test(
        String(e.reason?.message || e.reason),
      )
    )
      reload();
  });
  setTimeout(() => sessionStorage.removeItem("vy-reloaded"), 10_000);
}

try {
  localStorage.removeItem("vyune-query-cache-v1");
  localStorage.removeItem("vyune_art_cache_v4");
} catch {}

recoverFromStaleChunks();

if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(() => {}),
  );
}

if (process.env.NODE_ENV === "development" && location.search === "?board") {
  import("./experience/Board").then(({ Board }) => createRoot(root).render(<Board />));
} else createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>,
);
