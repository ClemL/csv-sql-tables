/* global document, window */
// Applies the saved display settings before first paint, so nothing flashes. A file rather than an inline script, which
// the Content-Security-Policy would block. The lists match src/state/display.ts; a default or an unknown value sets
// nothing.
(function () {
  var allowed = {
    theme: ["data-theme", "light", "dark", "oled", "contrast", "terminal", "paper", "fluent"],
    header: ["data-header", "compact"],
    density: ["data-density", "compact", "cozy"],
    textSize: ["data-text", "75", "90", "115", "130"],
    buttonSize: ["data-buttons", "medium", "small"],
  };
  for (var key in allowed) {
    try {
      var value = JSON.parse(window.localStorage.getItem("select-into:" + key));
      if (allowed[key].indexOf(value) > 0) document.documentElement.setAttribute(allowed[key][0], value);
    } catch {
      // Storage disabled or a damaged value: keep the default.
    }
  }
})();

// Keeps the install offer, often made before the page has rendered, for Display settings. This is
// INSTALL_CAPTURE_SCRIPT from src/ui/install.ts.
/* eslint-disable no-undef, no-empty, @typescript-eslint/no-unused-vars */
// prettier-ignore
if (window.addEventListener) (function(){var w=window;function f(){try{w.dispatchEvent(new Event("installpromptchange"))}catch(e){}}w.addEventListener('beforeinstallprompt',function(e){e.preventDefault();w.__installPrompt=e;f()});w.addEventListener('appinstalled',function(){w.__installPrompt=null;w.__appInstalled=true;f()})})();
