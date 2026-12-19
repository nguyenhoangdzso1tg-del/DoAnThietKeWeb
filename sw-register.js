/* Đăng ký Service Worker cho PWA (dùng chung cho mọi trang). */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("service-worker.js").catch(function () {});
  });
}
