export function go(url: string) {
  if (url !== location.pathname + location.search)
    history.pushState({ vy: true }, "", url);
  window.dispatchEvent(new Event("vy-route"));
}
