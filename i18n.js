(() => {
  const LANG = (window.SarhPrefs && window.SarhPrefs.getLang) ? window.SarhPrefs.getLang() : (localStorage.getItem("sarh-lang") || "ar");
  let dict = {};
  try {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", `i18n/${LANG}.json`, false);
    xhr.send();
    if (xhr.status === 200 || xhr.status === 0) {
      dict = JSON.parse(xhr.responseText || "{}");
    }
  } catch (error) {
    console.warn("i18n load failed", error);
  }
  window.__sarhDict = dict;
  window.SarhI18n = {
    lang: LANG,
    t: (key, fallback) => (dict && Object.prototype.hasOwnProperty.call(dict, key) && dict[key]) ? dict[key] : (fallback !== undefined ? fallback : key),
  };

  function apply() {
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      const key = node.getAttribute("data-i18n");
      if (dict[key]) node.textContent = dict[key];
    });
    document.querySelectorAll("[data-i18n-html]").forEach((node) => {
      const key = node.getAttribute("data-i18n-html");
      if (dict[key]) node.innerHTML = dict[key];
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
      const key = node.getAttribute("data-i18n-placeholder");
      if (dict[key]) node.setAttribute("placeholder", dict[key]);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
      const key = node.getAttribute("data-i18n-aria");
      if (dict[key]) node.setAttribute("aria-label", dict[key]);
    });
    document.querySelectorAll("[data-i18n-title]").forEach((node) => {
      const key = node.getAttribute("data-i18n-title");
      if (dict[key]) {
        node.textContent = dict[key];
        document.title = dict[key];
      }
    });
    document.querySelectorAll("meta[data-i18n-meta]").forEach((node) => {
      const key = node.getAttribute("data-i18n-meta");
      if (dict[key]) node.setAttribute("content", dict[key]);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply);
  } else {
    apply();
  }
})();