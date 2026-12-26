// Synchronous and same-origin so the first paint uses the chosen palette.
(() => {
  let selected;
  try {
    selected = localStorage.getItem("nest-theme");
  } catch {
    // Blocked storage still allows a temporary choice.
  }
  const theme = selected === "dark" || selected === "light"
    ? selected
    : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    theme === "dark" ? "#151517" : "#fafaf9";
})();
