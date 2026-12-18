/* ClassFlow 本地互动演示：共享工具 */
(function () {
  "use strict";

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function api(path, body, method) {
    const opts = { method: method || (body ? "POST" : "GET") };
    if (body) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.error) || ("HTTP " + res.status));
    }
    return data;
  }

  function timeText(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString("zh-CN", { hour12: false });
  }

  function roomFromQuery(fallback) {
    try {
      return new URLSearchParams(location.search).get("room") || fallback || "LOCAL01";
    } catch (e) {
      return fallback || "LOCAL01";
    }
  }

  function byId(id) { return document.getElementById(id); }

  window.LocalLive = { esc, api, timeText, roomFromQuery, byId };
})();
