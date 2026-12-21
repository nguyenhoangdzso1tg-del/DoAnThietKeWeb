/* =========================================================
   KHỞI TẠO TRANG NHẬP — xác thực rồi mới tải dữ liệu
   ========================================================= */
import { requireApproved, applyProfileUI, DEFAULT_AVATAR } from "./app-auth.js";
import { markProfileOnline } from "./presence.js";
import { loadStudents } from "./index-main.js";

const app = document.getElementById("app");
const profile = await requireApproved();

if (profile) {
  app.classList.remove("hidden");

  // Đánh dấu đang online (hiện chấm xanh trong danh sách quản trị)
  markProfileOnline(profile);

  // Hiện avatar + ẩn/hiện nút theo quyền (admin / quản lí / người dùng)
  applyProfileUI(profile);

  // ⭐ Chỉ hiện Danh sách cho mọi tài khoản đã duyệt (bỏ calendar.html)
  ["danhsach.html"].forEach((href) => {
    const el = document.querySelector('#sidebar a[href="' + href + '"]');
    if (el) el.style.display = "inline-flex";
  });
  const sendEl = document.getElementById("sendBtn");
  if (sendEl) sendEl.style.display = "inline-flex";
  const backEl = document.getElementById("backBtn");
  if (backEl) backEl.style.display = "inline-flex";

  const doorAvatar = document.getElementById("doorAvatar");
  if (doorAvatar) doorAvatar.src = profile.photoURL || DEFAULT_AVATAR;

  // Tải dữ liệu sau khi đã xác thực
  loadStudents();
}
