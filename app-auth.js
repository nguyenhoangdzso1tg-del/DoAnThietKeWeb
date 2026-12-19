/* =========================================================
   APP AUTH — kiểm tra đăng nhập / quyền / hồ sơ người dùng
   Dùng chung cho mọi trang sau khi đăng nhập Google.
   ========================================================= */
import {
  auth,
  db,
  terminate,
  clearIndexedDbPersistence,
  FIREBASE_CAMPUS
} from "./firebase.js";
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

export const ROLE_LABEL = {
  admin: "Admin",
  manager: "Quản lí",
  user: "Người dùng"
};

/* Tài khoản Khách: cùng một tên → cùng một email ảo → cùng một uid.
   Email được tạo tự động từ tên; người dùng không cần nhập Gmail. */
export const GUEST_COSO = "Chu Văn An";
export const GUEST_COSOS = ["Chu Văn An", "Mạc Cửu"];

export function normalizeGuestCoso(value) {
  const v = String(value || "").trim();
  return GUEST_COSOS.includes(v) ? v : GUEST_COSO;
}

export function isGuestEmail(email) {
  return /^g_[A-Za-z0-9_-]+@guest\.local$/i.test(String(email || "").trim());
}

/* Admin cứng: gmail này luôn là Admin, chỉ được tự đổi cơ sở */
export const HARD_ADMIN_EMAIL = "nguyenhoangdzso1tg@gmail.com";

export function isHardAdminProfile(p) {
  return (
    String((p && p.email) || "").trim().toLowerCase() === HARD_ADMIN_EMAIL
  );
}

export const DEFAULT_AVATAR =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
      '<circle cx="64" cy="64" r="64" fill="#cbd5e1"/>' +
      '<circle cx="64" cy="50" r="23" fill="#f8fafc"/>' +
      '<path d="M20 113c5-24 23-37 44-37s39 13 44 37" fill="#f8fafc"/>' +
    "</svg>"
  );

const CACHE_KEY = "vp_profile";

/* ---------- Theme ---------- */
export function applyTheme(theme) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
  try {
    localStorage.setItem("theme", t);
  } catch (e) {}
}

export function getTheme() {
  try {
    return localStorage.getItem("theme") === "dark" ? "dark" : "light";
  } catch (e) {
    return "light";
  }
}

/* ---------- Cache hồ sơ (để hiện avatar/nút nhanh) ---------- */
// Không lưu ảnh đại diện base64 trong localStorage: chỉ giữ URL từ xa.
function profileForCache(profile) {
  if (!profile) return profile;
  const copy = { ...profile };
  if (typeof copy.photoURL === "string" && copy.photoURL.startsWith("data:")) {
    copy.photoURL = "";
  }
  return copy;
}

export function getCachedProfile() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const profile = raw ? JSON.parse(raw) : null;
    if (
      profile &&
      typeof profile.photoURL === "string" &&
      profile.photoURL.startsWith("data:")
    ) {
      const clean = profileForCache(profile);
      localStorage.setItem(CACHE_KEY, JSON.stringify(clean));
      return clean;
    }
    return profile;
  } catch (e) {
    return null;
  }
}

export function cacheProfile(profile) {
  try {
    if (profile) {
      localStorage.setItem(CACHE_KEY, JSON.stringify(profileForCache(profile)));
    } else {
      localStorage.removeItem(CACHE_KEY);
    }
  } catch (e) {}
}

/* ---------- Quyền ---------- */
export function canManage(profile) {
  return !!profile && (profile.role === "admin" || profile.role === "manager");
}

export function isAdmin(profile) {
  return !!profile && profile.role === "admin";
}

/* ---------- Đọc / tạo hồ sơ users/{uid} ---------- */
/* Tự khôi phục admin cứng nếu trước đó bị tự hạ quyền hoặc lệch cơ sở */
async function healHardAdmin(ref, data) {
  const wrongCoso = data.coso !== FIREBASE_CAMPUS;
  if (
    isHardAdminProfile(data) &&
    (data.role !== "admin" || data.approved !== true || data.rejected === true || wrongCoso)
  ) {
    const patch = {
      role: "admin",
      approved: true,
      rejected: false,
      updatedAt: serverTimestamp()
    };
    if (wrongCoso) patch.coso = FIREBASE_CAMPUS;
    await updateDoc(ref, patch);
    data.role = "admin";
    data.approved = true;
    data.rejected = false;
    if (wrongCoso) data.coso = FIREBASE_CAMPUS;
  }
  return data;
}

export async function loadProfile(user, options = {}) {
  const create = options.create !== false;
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);

  if (snap.exists()) {
    return healHardAdmin(ref, { id: user.uid, ...snap.data() });
  }

  if (!create) return null;

  const isGuest = isGuestEmail(user.email);
  const guestCoso = normalizeGuestCoso(options.guestCoso);
  const chosenCoso = GUEST_COSOS.includes(String(options.coso || "").trim())
    ? String(options.coso).trim()
    : FIREBASE_CAMPUS;
  const isHardAdmin = isHardAdminProfile({ email: user.email });

  // Admin có thể xoá tài khoản Khách. Nếu uid đã bị khoá, không tạo lại hồ sơ.
  if (isGuest) {
    try {
      const banned = await getDoc(doc(db, "blockedUsers", user.uid));
      if (banned.exists()) {
        return {
          id: user.uid,
          email: "",
          displayName: user.displayName || "Người dùng",
          photoURL: "",
          role: "user",
          approved: false,
          rejected: true,
          coso: "",
          isGuest: true
        };
      }
    } catch (e) {
      // Chưa publish rules mới → collection blockedUsers chưa đọc được.
      // Vẫn tiếp tục luồng cũ (rules sẽ tự chặn nếu chưa cập nhật).
      console.warn("Không kiểm tra được trạng thái khoá của tài khoản Khách:", e);
    }
  }

  const data = {
    email: user.email || "",
    displayName:
      user.displayName ||
      (user.email ? user.email.split("@")[0] : "Người dùng"),
    photoURL: user.photoURL || "",
    role: isHardAdmin ? "admin" : "user",
    approved: isHardAdmin || isGuest,
    rejected: false,
    coso: isGuest ? guestCoso : chosenCoso,
    ...(isGuest ? { isGuest: true } : {}),
    theme: getTheme(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(ref, data);

  // Đọc lại để lấy serverTimestamp đã ghi
  const again = await getDoc(ref);
  return healHardAdmin(ref, {
    id: user.uid,
    ...(again.exists() ? again.data() : data)
  });
}

/* ---------- Chờ Firebase Auth khởi tạo (1 lần / trang) ---------- */
let authPromise = null;

export function getAuthData() {
  if (!authPromise) {
    authPromise = new Promise((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(
        auth,
        async (user) => {
          unsubscribe();
          try {
            if (!user) {
              resolve({ user: null, profile: null });
              return;
            }
            const profile = await loadProfile(user);
            cacheProfile(profile);
            if (profile && profile.theme) applyTheme(profile.theme);
            resolve({ user, profile });
          } catch (e) {
            reject(e);
          }
        },
        (err) => reject(err)
      );
    });
  }
  return authPromise;
}

/* ---------- Ghi thông tin cơ bản vào localStorage cho code cũ ---------- */
export function applyProfileToStorage(profile, user) {
  const name =
    (profile && profile.displayName) ||
    (user && user.displayName) ||
    (profile && profile.email) ||
    "Người dùng";
  try {
    localStorage.setItem("nguoiNhap", name);
    localStorage.setItem("coso", (profile && profile.coso) || "");
    localStorage.setItem("role", (profile && profile.role) || "user");
    localStorage.setItem("vp_email", (profile && profile.email) || "");
    if (user && user.uid) localStorage.setItem("vp_uid", user.uid);
  } catch (e) {}
}

/* ---------- Màn hình chặn (không đủ quyền / chưa gán cơ sở) ---------- */
function showBlocking(message, options = {}) {
  document.documentElement.setAttribute("data-theme", getTheme());

  let box = document.getElementById("authBlockingOverlay");
  if (!box) {
    box = document.createElement("div");
    box.id = "authBlockingOverlay";
    box.className = "auth-blocking";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Không thể truy cập");
    document.body.appendChild(box);
  }

  // Dựng bằng DOM + class CSS (dùng token), không còn inline style hard-code.
  box.textContent = "";

  const card = document.createElement("div");
  card.className = "auth-blocking-card";

  const icon = document.createElement("div");
  icon.className = "auth-blocking-icon";
  icon.textContent = "🔒";

  const heading = document.createElement("h2");
  heading.className = "auth-blocking-title";
  heading.textContent = "Không thể truy cập";

  const text = document.createElement("p");
  text.className = "auth-blocking-text";
  // message do chính code nội bộ tạo ra (có chứa <b>), giữ lại để hiển thị nhấn mạnh.
  text.innerHTML = String(message || "");

  const actions = document.createElement("div");
  actions.className = "auth-blocking-actions";

  if (options.showProfile !== false) {
    const profileLink = document.createElement("a");
    profileLink.href = "profile.html";
    profileLink.className = "auth-blocking-btn is-primary";
    profileLink.textContent = "Hồ sơ";
    actions.appendChild(profileLink);
  }

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "authBlockingLogout";
  btn.className = "auth-blocking-btn";
  btn.textContent = "Đăng xuất";
  btn.onclick = () => logout();
  actions.appendChild(btn);

  card.append(icon, heading, text, actions);
  box.appendChild(card);
}

/* ---------- Guard chính ---------- */
/**
 * requireApproved({
 *   requireCoso: true,
 *   requireRole: ["admin","manager"],
 *   redirect: "login.html"
 * })
 * Trả về profile nếu hợp lệ, null nếu đã chuyển trang / bị chặn.
 */
export async function requireApproved(options = {}) {
  const {
    requireCoso = true,
    requireRole = null,
    redirect = "login.html"
  } = options;

  let data;
  try {
    data = await getAuthData();
  } catch (e) {
    console.error("Lỗi kiểm tra đăng nhập:", e);
    showBlocking("Không kiểm tra được trạng thái đăng nhập. Kiểm tra mạng rồi tải lại trang.");
    return null;
  }

  if (!data.user) {
    const next = encodeURIComponent(
      location.pathname.split("/").pop() + location.search
    );
    location.replace(redirect + "?next=" + next);
    return null;
  }

  const profile = data.profile;

  if (!profile) {
    showBlocking("Không tìm thấy hồ sơ người dùng. Hãy đăng nhập lại.");
    return null;
  }

  if (profile.rejected === true) {
    showBlocking("Tài khoản của bạn đã bị từ chối. Liên hệ admin để được mở lại.");
    return null;
  }

  if (profile.approved !== true) {
    showBlocking(
      "Tài khoản đang chờ admin duyệt. Vui lòng quay lại sau khi được duyệt.",
      { showProfile: false }
    );
    return null;
  }

  if (requireRole && !requireRole.includes(profile.role)) {
    showBlocking(
      "Bạn không có quyền truy cập trang này. Trang này chỉ dành cho " +
        requireRole.map((r) => ROLE_LABEL[r] || r).join(" / ") +
        "."
    );
    return null;
  }

  if (requireCoso && !profile.coso) {
    showBlocking(
      "Tài khoản đã được duyệt nhưng <b>chưa được gán cơ sở</b>. Vui lòng liên hệ admin để chọn cơ sở (" +
      ((window.APP_CONFIG && window.APP_CONFIG.COSO_NAMES || []).join(" / ") || "Chu Văn An / Mạc Cửu") + ")."
    );
    return null;
  }

  applyProfileToStorage(profile, data.user);
  applyTheme(profile.theme || getTheme());

  window.currentUser = data.user;
  window.currentProfile = profile;

  return profile;
}

/* ---------- Cập nhật giao diện theo hồ sơ ---------- */
export function applyProfileUI(profile) {
  if (!profile) profile = getCachedProfile();
  if (!profile) return;

  // Dùng cho CSS: user thường không có nút Quản lí SV -> dồn nút Cúp lại gần
  document.body.classList.toggle("no-manager", !canManage(profile));
  document.body.classList.toggle("is-admin", isAdmin(profile));

  document.querySelectorAll("[data-profile-name]").forEach((el) => {
    el.textContent = profile.displayName || profile.email || "Người dùng";
  });

  document.querySelectorAll("[data-profile-avatar]").forEach((el) => {
    if (el.tagName === "IMG") {
      el.src = profile.photoURL || DEFAULT_AVATAR;
      el.alt = profile.displayName || "Avatar";
    }
  });

  document.querySelectorAll("[data-profile-role]").forEach((el) => {
    el.textContent = ROLE_LABEL[profile.role] || profile.role || "Người dùng";
  });

  document.querySelectorAll("[data-admin-only]").forEach((el) => {
    el.style.display = isAdmin(profile) ? "" : "none";
  });

  document.querySelectorAll("[data-manager-only]").forEach((el) => {
    el.style.display = canManage(profile) ? "" : "none";
  });

  document
    .querySelectorAll("[data-manager-disabled]")
    .forEach((el) => {
      el.disabled = !canManage(profile);
      el.style.opacity = canManage(profile) ? "" : ".45";
    });
}

/* ---------- Đăng xuất ---------- */
export async function logout() {
  // Không xóa vi phạm chưa gửi: lưu theo uid để đăng nhập lại vẫn còn.
  try {
    const uid = localStorage.getItem("vp_uid");
    const raw = uid ? localStorage.getItem("violationList_" + uid) : null;
    const pending = raw ? JSON.parse(raw).length : 0;
    if (pending > 0 && typeof window.uiConfirm === "function") {
      const ok = await window.uiConfirm(
        "Bạn còn " + pending + " dòng vi phạm chưa gửi.\n" +
        "Dữ liệu vẫn được lưu riêng cho tài khoản này và sẽ hiện lại khi đăng nhập lại.\n\n" +
        "Vẫn đăng xuất?",
        { title: "Có dữ liệu chưa gửi", okText: "Đăng xuất", danger: true }
      );
      if (!ok) return;
    }
  } catch (e) {
    console.warn("Không đọc được dữ liệu chưa gửi khi đăng xuất:", e);
  }

  try {
    await signOut(auth);
  } catch (e) {
    console.error(e);
  }

  // Đóng Firestore trước, rồi mới xóa cache IndexedDB. Việc terminate có thể
  // thất bại nếu tab khác đang mở; luôn tiếp tục dọn localStorage và chuyển trang.
  try {
    await terminate(db);
  } catch (e) {
    console.warn("Không terminate được Firestore (tab khác đang mở?):", e);
  }
  try {
    await clearIndexedDbPersistence(db);
  } catch (e) {
    console.warn("Không xóa được cache IndexedDB Firestore:", e);
  }

  try {
    [
      "nguoiNhap",
      "coso",
      "role",
      "vp_admin",
      "vp_profile",
      "vp_email",
      "vp_last_date",
      "vp_last_buoi"
    ].forEach((key) => localStorage.removeItem(key));

    // Cache dữ liệu sinh viên / ngày.
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith("vp_student_") || key.startsWith("vp_day_")) {
        localStorage.removeItem(key);
      }
    });
    // CỐ Ý GIỮ: violationList_<uid>, violationList (cũ), vp_uid
  } catch (e) {}
  window.location.replace("login.html");
}
