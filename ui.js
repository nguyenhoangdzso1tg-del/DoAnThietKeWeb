/* UI dùng chung: toast + modal xác nhận (không dùng alert/confirm của trình duyệt).
   Màu sắc lấy từ bộ token trong theme.css để sáng/tối đồng nhất. */
(function () {
  let style = document.getElementById("uiStyles");
  if (!style) {
    style = document.createElement("style");
    style.id = "uiStyles";
    document.head.appendChild(style);
  }

  style.textContent = `
@keyframes uiToastIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
#uiToastHost{position:fixed;right:16px;bottom:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:min(92vw,380px)}
.ui-toast{padding:11px 14px;border-radius:var(--radius-sm,12px);color:var(--primary-ink,#fff);font-size:14px;line-height:1.45;box-shadow:var(--shadow,0 8px 24px rgba(15,23,42,.28));animation:uiToastIn .18s ease-out;transition:opacity .2s ease,transform .2s ease}
.ui-toast-info{background:var(--theme-text,#0f172a)}
.ui-toast-success{background:var(--success,var(--success-strong))}
.ui-toast-error{background:var(--danger,#b91c1c)}
.ui-toast-warn{background:var(--warn,#b45309)}
.ui-confirm-overlay{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.55);backdrop-filter:blur(4px)}
.ui-confirm-box{width:min(100%,420px);background:var(--theme-card,#fff);color:var(--theme-text,#0f172a);border:1px solid var(--theme-border,#e2e8f0);border-radius:var(--radius,16px);padding:20px;box-shadow:var(--shadow,0 24px 60px rgba(15,23,42,.35));font-family:inherit}
.ui-confirm-title{margin:0 0 10px;font-size:18px;font-weight:700}
.ui-confirm-body{margin:0 0 18px;font-size:14px;line-height:1.55;color:var(--theme-muted,#334155);white-space:pre-line}
.ui-confirm-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.ui-confirm-cancel,.ui-confirm-ok{min-height:40px;padding:8px 14px;border-radius:var(--radius-sm,10px);font-size:14px;font-weight:600;cursor:pointer}
.ui-confirm-cancel{border:1px solid var(--theme-border,#cbd5e1);background:var(--theme-input,#f8fafc);color:var(--theme-text,#334155)}
.ui-confirm-ok{border:1px solid var(--primary,#2563eb);background:var(--primary,#2563eb);color:var(--primary-ink,#fff)}
.ui-confirm-ok.is-danger{border-color:var(--danger,#dc2626);background:var(--danger,#dc2626)}
`;

  let toastHost = null;
  let confirmHost = null;
  let confirmResolve = null;
  let confirmSeq = 0;

  function ensureToastHost() {
    if (toastHost && toastHost.isConnected) return toastHost;
    toastHost = document.createElement("div");
    toastHost.id = "uiToastHost";
    toastHost.setAttribute("aria-live", "polite");
    document.body.appendChild(toastHost);
    return toastHost;
  }

  window.uiToast = function uiToast(message, type, ms) {
    type = type || "info";
    ms = ms || 3500;
    try {
      const host = ensureToastHost();
      const el = document.createElement("div");
      el.className = "ui-toast ui-toast-" + type;
      el.setAttribute("role", type === "error" ? "alert" : "status");
      el.textContent = String(message || "");
      host.appendChild(el);
      window.setTimeout(function () {
        el.style.opacity = "0";
        el.style.transform = "translateY(6px)";
        window.setTimeout(function () { el.remove(); }, 220);
      }, ms);
      return el;
    } catch (e) {
      console.warn("[uiToast]", message, e);
      return null;
    }
  };

  window.uiConfirm = function uiConfirm(message, options) {
    options = options || {};
    return new Promise(function (resolve) {
      try {
        // Nếu có modal cũ còn mở, đóng hẳn (gỡ listener, trả focus) rồi trả false.
        if (confirmHost && confirmHost.isConnected &&
            typeof confirmHost._uiDone === "function") {
          confirmHost._uiDone(false);
        }

        const previouslyFocused = document.activeElement;
        const seq = ++confirmSeq;
        const titleId = "uiConfirmTitle_" + seq;
        const bodyId = "uiConfirmBody_" + seq;

        const host = document.createElement("div");
        confirmHost = host;
        confirmResolve = resolve;
        host.className = "ui-confirm-overlay";

        const box = document.createElement("div");
        box.className = "ui-confirm-box";
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-labelledby", titleId);
        box.setAttribute("aria-describedby", bodyId);

        const title = document.createElement("h3");
        title.id = titleId;
        title.className = "ui-confirm-title";
        title.textContent = options.title || "Xác nhận";

        const body = document.createElement("p");
        body.id = bodyId;
        body.className = "ui-confirm-body";
        body.textContent = String(message || "");

        const actions = document.createElement("div");
        actions.className = "ui-confirm-actions";

        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = options.cancelText || "Hủy";
        cancel.className = "ui-confirm-cancel";

        const ok = document.createElement("button");
        ok.type = "button";
        ok.textContent = options.okText || "Xác nhận";
        ok.className = "ui-confirm-ok" + (options.danger ? " is-danger" : "");

        function done(value) {
          document.removeEventListener("keydown", onKey);
          if (host.isConnected) host.remove();
          if (confirmHost === host) {
            confirmHost = null;
            confirmResolve = null;
          }
          // Trả focus về nút đã mở modal.
          if (previouslyFocused && previouslyFocused.isConnected &&
              typeof previouslyFocused.focus === "function") {
            previouslyFocused.focus();
          }
          resolve(value);
        }
        // Để lần mở modal sau có thể đóng sạch modal này.
        host._uiDone = done;

        function onKey(e) {
          if (e.key === "Escape") {
            e.preventDefault();
            done(false);
            return;
          }
          // Enter chỉ xác nhận khi KHÔNG phải thao tác nguy hiểm.
          if (e.key === "Enter") {
            e.preventDefault();
            done(!options.danger);
            return;
          }
          if (e.key === "Tab") {
            const first = cancel;
            const last = ok;
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }

        cancel.onclick = function () { done(false); };
        ok.onclick = function () { done(true); };
        host.onclick = function (e) { if (e.target === host) done(false); };
        document.addEventListener("keydown", onKey);

        actions.append(cancel, ok);
        box.append(title, body, actions);
        host.appendChild(box);
        document.body.appendChild(host);

        // Xoá thì mặc định focus vào Hủy; Enter sẽ không kích hoạt Xóa.
        (options.danger ? cancel : ok).focus();
      } catch (e) {
        console.warn("[uiConfirm]", message, e);
        resolve(false);
      }
    });
  };

  // Service Worker báo có bản mới sau khi deploy.
  if ("serviceWorker" in navigator && navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", function (e) {
      if (e.data && e.data.type === "APP_UPDATED") {
        window.uiToast("Có bản mới. Tải lại trang để dùng phiên bản " + (e.data.version || "") + ".", "info", 8000);
      }
    });
  }
})();
