(() => {
  document.documentElement.dataset.theme = "light";
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = "#0f1a33";
})();
