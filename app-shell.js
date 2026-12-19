/* Thanh điều hướng dưới cùng dùng chung cho các trang chính trên điện thoại. */
(function () {
  function init() {
  var file = (location.pathname.split("/").pop() || "index.html").split("?")[0];

  // Các trang công cụ / đăng nhập không cần bottom nav.
  var skip = [
    "login.html",
    "quanly-sv.html",
    "gan-coso.html",
    "upload-students.html",
    "xoa-students.html"
  ];
  if (skip.indexOf(file) !== -1) return;
  if (document.getElementById("appBottomNav")) return;

  var profile = null;
  try {
    profile = JSON.parse(localStorage.getItem("vp_profile") || "null");
  } catch (e) {
    profile = null;
  }

  var items = [
    { href: "index.html", icon: "house", label: "Nhập" },
    { href: "danhsach.html", icon: "list", label: "Danh sách" }
  ];

  if (profile && (profile.role === "admin" || profile.role === "manager")) {
    items.push({ href: "calendar.html", icon: "calendar-days", label: "Lịch" });
  }

  items.push({ href: "profile.html", icon: "user", label: "Hồ sơ" });

  if (profile && profile.role === "admin") {
    items.push({ href: "admin.html", icon: "users-gear", label: "Quản trị" });
  }

  var nav = document.createElement("nav");
  nav.id = "appBottomNav";
  nav.className = "app-bottom-nav";
  nav.setAttribute("aria-label", "Điều hướng chính");

  items.forEach(function (item) {
    var link = document.createElement("a");
    link.href = item.href;
    link.className = "app-nav-item" + (file === item.href ? " active" : "");
    if (file === item.href) link.setAttribute("aria-current", "page");

    var icon = document.createElement("span");
    icon.className = "app-nav-icon";
    icon.setAttribute("aria-hidden", "true");
    if (typeof window.appIcon === "function") {
      icon.innerHTML = window.appIcon(item.icon);
    }

    var text = document.createElement("span");
    text.textContent = item.label;

    link.append(icon, text);
    nav.appendChild(link);
  });

  document.body.appendChild(nav);
  document.body.classList.add("has-app-nav");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
