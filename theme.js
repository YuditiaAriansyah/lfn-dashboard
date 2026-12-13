/* Tema tampilan LFN: "light" (default) atau "dark".
   Dimuat sinkron di <head> setiap halaman agar tidak ada kedip warna saat dibuka.
   Pilihan disimpan di localStorage dan ikut ke semua tab/iframe dengan origin yang sama. */
(function () {
  var KEY = "lfn.theme";
  var root = document.documentElement;
  var listeners = [];

  function read() {
    try {
      var q = new URLSearchParams(location.search).get("theme");
      if (q === "dark" || q === "light") return q;
      return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
    } catch (e) { return "light"; }
  }
  function apply(t) {
    root.setAttribute("data-theme", t);
    root.style.colorScheme = t;
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](t); } catch (e) {} }
  }

  apply(read());

  window.lfnTheme = {
    get: function () { return root.getAttribute("data-theme") || "light"; },
    set: function (t) {
      t = t === "dark" ? "dark" : "light";
      try { localStorage.setItem(KEY, t); } catch (e) {}
      apply(t);
    },
    toggle: function () { this.set(this.get() === "dark" ? "light" : "dark"); },
    onChange: function (fn) { listeners.push(fn); }
  };

  // perubahan dari tab/iframe lain
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) apply(read());
  });

  // tombol [data-theme-toggle]: ikon & label mengikuti tema aktif
  var SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>';
  function paint(btn) {
    var dark = window.lfnTheme.get() === "dark";
    var label = dark ? "Ganti ke mode terang" : "Ganti ke mode gelap";
    btn.innerHTML = (dark ? SUN : MOON) + (btn.hasAttribute("data-theme-text") ? "<span>" + (dark ? "Terang" : "Gelap") + "</span>" : "");
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.setAttribute("aria-pressed", dark ? "true" : "false");
  }
  function bind() {
    var btns = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        if (b._lfnTheme) return;
        b._lfnTheme = true;
        paint(b);
        b.addEventListener("click", function () { window.lfnTheme.toggle(); });
      })(btns[i]);
    }
  }
  listeners.push(function () {
    var btns = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < btns.length; i++) paint(btns[i]);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
  window.lfnTheme.bind = bind;
})();
