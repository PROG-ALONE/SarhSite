(() => {
  const THEME_KEY = "sarh-theme";
  const LANG_KEY = "sarh-lang";
  function resolvedTheme(pref) {
    if (!pref || pref === "system") return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return pref === "dark" ? "dark" : "light";
  }
  function applyTheme(pref) {
    const theme = resolvedTheme(pref);
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#0f131a" : "#f7f5f0";
  }
  function applyLang(lang) {
    const value = lang === "en" ? "en" : "ar";
    const root = document.documentElement;
    root.lang = value;
    root.dir = value === "ar" ? "rtl" : "ltr";
    root.dataset.lang = value;
  }
  applyTheme(localStorage.getItem(THEME_KEY) || "system");
  applyLang(localStorage.getItem(LANG_KEY) || "ar");
  window.SarhPrefs = {
    getTheme: () => localStorage.getItem(THEME_KEY) || "system",
    setTheme: (value) => {
      const next = ["light", "dark", "system"].includes(value) ? value : "system";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
      document.dispatchEvent(new CustomEvent("sarh:theme", { detail: next }));
    },
    getLang: () => localStorage.getItem(LANG_KEY) || "ar",
    setLang: (value) => {
      const next = value === "en" ? "en" : "ar";
      localStorage.setItem(LANG_KEY, next);
      applyLang(next);
      location.reload();
    },
    reset: () => {
      localStorage.removeItem(THEME_KEY);
      localStorage.removeItem(LANG_KEY);
      applyTheme("system");
      applyLang("ar");
      location.reload();
    }
  };
  const mq = matchMedia("(prefers-color-scheme: dark)");
  if (mq.addEventListener) mq.addEventListener("change", () => {
    if ((localStorage.getItem(THEME_KEY) || "system") === "system") applyTheme("system");
  });
})();
