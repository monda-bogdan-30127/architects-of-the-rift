export function startNextSplit() {
  if (typeof window === "undefined") return;

  window.localStorage.removeItem("rift-series-state");
  window.localStorage.removeItem("rift-active-series-draft");

  Object.keys(window.localStorage).forEach((key) => {
    if (key.startsWith("rift-regular-season-awards-shown")) {
      window.localStorage.removeItem(key);
    }
  });

  window.location.reload();
}
