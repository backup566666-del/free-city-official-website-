(function () {
  var RELOAD_KEY = "freecity_chunk_reload_at";
  var COOLDOWN_MS = 15000;

  function isModuleFetchError(errOrMsg) {
    var msg =
      typeof errOrMsg === "string"
        ? errOrMsg
        : errOrMsg && typeof errOrMsg.message === "string"
          ? errOrMsg.message
          : String(errOrMsg || "");
    return (
      msg.indexOf("Failed to fetch dynamically imported module") !== -1 ||
      msg.indexOf("Importing a module script failed") !== -1 ||
      msg.indexOf("Outdated Optimize Dep") !== -1
    );
  }

  function tryReloadOnce(event) {
    try {
      var last = Number(window.sessionStorage.getItem(RELOAD_KEY) || "0");
      if (Date.now() - last < COOLDOWN_MS) return;
      if (event && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
    } catch (_) {
      // Ignore storage errors inside restricted iframes.
    }
  }

  window.addEventListener("vite:preloadError", function (event) {
    tryReloadOnce(event);
  });

  window.addEventListener("unhandledrejection", function (event) {
    if (isModuleFetchError(event && event.reason)) {
      tryReloadOnce(event);
    }
  });

  window.addEventListener("error", function (event) {
    if (isModuleFetchError((event && event.error) || (event && event.message))) {
      tryReloadOnce(event);
    }
  });
})();
