/* =========================================================
   CẤU HÌNH FIREBASE THEO CƠ SỞ
   - "Chu Văn An": Firebase project thứ 3 (tạo mới, clone dữ liệu cũ).
   - "Mạc Cửu"   : Firebase project hiện tại webqlvp.
   Chỉ cần sửa config ở file này khi tạo project mới.
   ========================================================= */

export const FIREBASE_PROJECTS = {
  "Chu Văn An": {
    apiKey: "AIzaSyAlE7MfAIwQJ70vEzUSns9USO7hsJiEDh0",
    authDomain: "webqlvp1.firebaseapp.com",
    projectId: "webqlvp1",
    storageBucket: "webqlvp1.firebasestorage.app",
    messagingSenderId: "1014988530142",
    appId: "1:1014988530142:web:4037e64f698b622897fd4f",
    measurementId: "G-EZCQXMEZHC"
  },
  "Mạc Cửu": {
    apiKey: "AIzaSyDrUCoKBY5zWhmn8lncpxVr3e6foaZV_II",
    authDomain: "webqlvp.firebaseapp.com",
    projectId: "webqlvp",
    storageBucket: "webqlvp.firebasestorage.app",
    messagingSenderId: "452459716749",
    appId: "1:452459716749:web:a6e06b8013b1ca9fb682c4"
  }
};

export const ACTIVE_CAMPUS_KEY = "vp_firebase_coso";
export const CAMPUS_NAMES = Object.keys(FIREBASE_PROJECTS);

export function normalizeCampus(value) {
  const v = String(value || "").trim();
  return FIREBASE_PROJECTS[v] ? v : CAMPUS_NAMES[0];
}

/* Cơ sở đang dùng cho project Firebase của trang hiện tại:
   ưu tiên lựa chọn ở trang đăng nhập, sau đó tới hồ sơ đã lưu trên máy. */
export function getActiveCampus() {
  try {
    const saved = localStorage.getItem(ACTIVE_CAMPUS_KEY);
    if (saved && FIREBASE_PROJECTS[saved]) return saved;
  } catch (e) {}

  try {
    const raw = localStorage.getItem("vp_profile");
    const profile = raw ? JSON.parse(raw) : null;
    if (profile && FIREBASE_PROJECTS[profile.coso]) return profile.coso;
  } catch (e) {}

  return CAMPUS_NAMES[0];
}

export function setActiveCampus(campus) {
  const value = normalizeCampus(campus);
  try {
    localStorage.setItem(ACTIVE_CAMPUS_KEY, value);
  } catch (e) {}
  return value;
}