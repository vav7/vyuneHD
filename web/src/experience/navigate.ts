export function go(url: string) {
  history.replaceState({...history.state, scrollTop: document.getElementById("scrollable-page")?.scrollTop}, "");
  if (url !== location.pathname + location.search)
    history.pushState({
      vy: true,
      tab: ["/","/browse","/favorites","/search"].includes(location.pathname)
        ? location.pathname : history.state?.tab,
    }, "", url);
  window.dispatchEvent(new Event("vy-route"));
}
