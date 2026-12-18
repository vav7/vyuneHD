export function go(url: string) {
  history.replaceState({...history.state, scrollTop: document.getElementById("scrollable-page")?.scrollTop}, "");
  if (url !== location.pathname + location.search)
    history.pushState({ vy: true }, "", url);
  window.dispatchEvent(new Event("vy-route"));
}
