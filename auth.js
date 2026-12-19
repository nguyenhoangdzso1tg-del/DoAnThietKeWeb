/* =========================================================
   ĐĂNG NHẬP GOOGLE + CHỜ ADMIN DUYỆT
   ========================================================= */
import { auth, googleProvider, FIREBASE_CAMPUS } from "./firebase.js";
import {
  normalizeCampus,
  setActiveCampus
} from "./firebase-projects.js";
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
import {
  loadProfile,
  applyTheme,
  getTheme,
  cacheProfile,
  DEFAULT_AVATAR,
  logout,
  isGuestEmail,
  normalizeGuestCoso
} from "./app-auth.js";

const googleBtn = document.getElementById("googleBtn");
const guestBtn = document.getElementById("guestBtn");
const guestName = document.getElementById("guestName");
const guestCosoEl = document.getElementById("guestCoso");
const guestSaved = document.getElementById("guestSaved");
const guestSavedList = document.getElementById("guestSavedList");
const loginView = document.getElementById("loginView");
const pendingView = document.getElementById("pendingView");
const pendingAvatar = document.getElementById("pendingAvatar");
const pendingName = document.getElementById("pendingName");
const pendingEmail = document.getElementById("pendingEmail");
const pendingStatus = document.getElementById("pendingStatus");
const pendingMsg = document.getElementById("pendingMsg");
const refreshBtn = document.getElementById("refreshBtn");
const logoutBtn = document.getElementById("logoutBtn");
const msg = document.getElementById("msg");
const themeToggle = document.getElementById("themeToggle");

/* ---------- Trình duyệt trong app (Zalo/FB/...): Google hay bị chặn ---------- */
function detectInAppBrowser() {
  const ua = navigator.userAgent || "";
  if (/Zalo/i.test(ua)) return "Zalo";
  if (/Messenger|FBAN|FBAV|FB_IAB/i.test(ua)) return "Messenger/Facebook";
  if (/MicroMessenger/i.test(ua)) return "WeChat";
  if (/Line\//i.test(ua)) return "LINE";
  if (/Telegram/i.test(ua)) return "Telegram";
  return "";
}
const inAppBrowser = detectInAppBrowser();

function showInAppWarning() {
  if (!inAppBrowser || !msg) return;
  setMsg(
    "Bạn đang mở web trong trình duyệt của <b>" + inAppBrowser + "</b>. " +
    "Google đăng nhập thường bị chặn popup/cookie ở đây.<br>" +
    "Bấm <b>⋯ / ⋮</b> → <b>Mở bằng Chrome/Safari</b> rồi thử lại.<br>" +
    '<button type="button" class="copy-link-btn" id="copyLinkBtn">Sao chép link này</button>',
    "error"
  );
}

if (msg) {
  msg.addEventListener("click", async (e) => {
    if (!e.target.closest("#copyLinkBtn")) return;
    try {
      await navigator.clipboard.writeText(location.href);
      e.target.textContent = "Đã sao chép ✅";
    } catch (_) {
      window.prompt("Sao chép link này:", location.href);
    }
  });
}

/* ---------- Trang sẽ quay lại sau khi đăng nhập ---------- */
function safeNext() {
  const raw = new URLSearchParams(location.search).get("next") || "";
  const file = raw.split("?")[0];
  // Chỉ cho phép file .html trong cùng thư mục, tránh chuyển hướng ra ngoài
  if (/^[a-zA-Z0-9._-]+\.html$/.test(file) && !file.startsWith(".")) {
    return raw;
  }
  return "index.html";
}

/* ---------- Thông báo ---------- */
function setMsg(text, type) {
  msg.className = "msg" + (type ? " " + type : "");
  msg.innerHTML = text || "";
}

// Thông báo lỗi lấy từ exception: luôn dùng textContent để không chèn HTML.
function setMsgPlain(text, type) {
  msg.className = "msg" + (type ? " " + type : "");
  msg.textContent = String(text || "");
}

/* ---------- Hiện giao diện ---------- */
function showLogin() {
  loginView.classList.remove("hidden");
  pendingView.classList.add("hidden");
  setMsg("");
  showInAppWarning();
}

function showPending(profile) {
  loginView.classList.add("hidden");
  pendingView.classList.remove("hidden");
  setMsg("");

  pendingAvatar.src = profile.photoURL || DEFAULT_AVATAR;
  pendingName.textContent = profile.displayName || "Người dùng";
  pendingEmail.textContent = profile.email || "";

  const rejected = profile.rejected === true;
  pendingStatus.className = "status-pill " + (rejected ? "rejected" : "pending");
  pendingStatus.innerHTML =
    window.appIcon(rejected ? "circle-xmark" : "hourglass-half") +
    " " +
    (rejected ? "Tài khoản bị từ chối" : "Chờ admin duyệt");

  pendingMsg.innerHTML = rejected
    ? "Tài khoản của bạn đã bị từ chối. Vui lòng liên hệ admin để được mở lại."
    : "Bạn đã đăng nhập thành công. Vui lòng chờ admin duyệt tài khoản.<br>Nhấn <b>Kiểm tra lại</b> sau khi admin đã duyệt.";
}

/* ---------- Điều hướng theo trạng thái ---------- */
let routing = false;
let lastUser = null;
let guestDisplayName = ""; // tên nhập ở nút "Vào nhanh bằng tài khoản Khách"
let guestCosoChoice = "";  // cơ sở khách chọn khi tạo tài khoản lần đầu

/* ---------- Chọn cơ sở = chọn Firebase project ---------- */
function selectedCampus() {
  return normalizeCampus(guestCosoEl ? guestCosoEl.value : FIREBASE_CAMPUS);
}

function clearCampusScopedCache() {
  try {
    ["vp_profile", "coso", "role", "vp_email", "vp_uid", "vp_last_date", "vp_last_buoi"]
      .forEach((key) => localStorage.removeItem(key));
    Object.keys(localStorage).forEach((key) => {
      if (
        key.startsWith("vp_student_") ||
        key.startsWith("vp_day_")
      ) {
        localStorage.removeItem(key);
      }
    });
    // Giữ vp_guests (tài khoản Khách của mọi cơ sở) và violationList_<uid> (bản nháp).
  } catch (e) {}
}

function switchCampus(campus) {
  const target = normalizeCampus(campus);
  if (target === FIREBASE_CAMPUS) return false;
  setActiveCampus(target);
  clearCampusScopedCache();
  window.location.reload();
  return true;
}

if (guestCosoEl) {
  guestCosoEl.value = FIREBASE_CAMPUS;
  guestCosoEl.addEventListener("change", () => {
    switchCampus(guestCosoEl.value);
  });
}

async function routeUser(user, forceRefresh) {
  if (routing) return;
  routing = true;

  try {
    if (!user) {
      lastUser = null;
      showLogin();
      return;
    }

    lastUser = user;

    // Với tài khoản Khách, onAuthStateChanged có thể chạy trước hoặc sau lần bấm
    // nút. Gắn tên vào Auth ngay trước khi đọc/tạo hồ sơ để tên không bị trễ.
    if (guestDisplayName && isGuestEmail(user.email)) {
      const desiredName = guestDisplayName;
      guestDisplayName = "";
      try {
        await updateProfile(user, { displayName: desiredName });
      } catch (e) {
        console.warn("Không lưu được tên Khách:", e);
      }
    }

    // Chỉ dùng cơ sở đã chọn cho tài khoản Khách sắp tạo mới; tài khoản đã
    // tồn tại giữ nguyên cơ sở cũ (loadProfile trả về hồ sơ sẵn có).
    const guestUser = isGuestEmail(user.email);

    const profile = await loadProfile(user, {
      create: true,
      coso: FIREBASE_CAMPUS,
      guestCoso: guestUser ? guestCosoChoice || FIREBASE_CAMPUS : ""
    });
    if (guestUser) guestCosoChoice = "";

    // Tài khoản Khách bị admin xoá/khoá: bỏ gợi ý đã lưu trên máy này.
    if (guestUser && profile && profile.rejected === true) {
      removeGuestRecord({
        uid: user.uid,
        email: user.email,
        name: profile.displayName || guestDisplayName,
        coso: profile.coso
      });
      renderSavedGuests(loadLocalGuests());
    }

    if (profile && profile.approved === true && profile.rejected !== true) {
      cacheProfile(profile);
      if (profile.theme) applyTheme(profile.theme);
      window.location.replace(safeNext());
      return;
    }

    showPending(profile || {});
  } catch (e) {
    console.error(e);
    setMsgPlain(
      "Không đọc được hồ sơ người dùng. Kiểm tra kết nối mạng và quyền Firestore. " +
        (e && e.code ? "(" + e.code + ")" : ""),
      "error"
    );
  } finally {
    routing = false;
  }
}

/* ---------- Đăng nhập Google ---------- */
googleBtn.addEventListener("click", async () => {
  if (inAppBrowser) {
    showInAppWarning();
    return;
  }

  if (selectedCampus() !== FIREBASE_CAMPUS) {
    switchCampus(selectedCampus());
    return;
  }

  setMsg("");
  googleBtn.disabled = true;
  const old = googleBtn.innerHTML;
  googleBtn.innerHTML =
    '<span class="spinner" aria-hidden="true"></span> Đang mở Google...';

  try {
    const result = await signInWithPopup(auth, googleProvider);
    await routeUser(result.user, true);
  } catch (e) {
    console.error(e);
    const code = e && e.code ? e.code : "";

    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      // Không dùng signInWithRedirect trên GitHub Pages/mobile:
      // nhiều trình duyệt chặn sessionStorage của authDomain -> lỗi "missing initial state".
      setMsg(
        "Trình duyệt đang chặn cửa sổ đăng nhập Google. " +
        "Hãy cho phép popup cho trang này rồi thử lại, hoặc mở trang bằng Chrome/Safari thường (không dùng trình duyệt trong app).",
        "error"
      );
      return;
    }

    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      setMsg("Bạn đã đóng cửa sổ đăng nhập Google.", "error");
    } else if (code === "auth/unauthorized-domain") {
      setMsg(
        "Tên miền chưa được Firebase cho phép. Vào Firebase Console → Authentication → Settings → Authorized domains để thêm tên miền này.",
        "error"
      );
    } else if (code === "auth/operation-not-allowed") {
      setMsg(
        "Chưa bật đăng nhập Google. Vào Firebase Console → Authentication → Sign-in method → bật Google.",
        "error"
      );
    } else {
      setMsgPlain("Đăng nhập thất bại: " + (code || "không rõ mã lỗi") + ".", "error");
    }
  } finally {
    googleBtn.disabled = false;
    googleBtn.innerHTML = old;
  }
});

/* ---------- Đăng nhập nhanh bằng tài khoản Khách (chỉ cần tên) ----------
   Mỗi lần tạo mới: email ảo + mật khẩu ngẫu nhiên, lưu riêng trong localStorage
   của thiết bị này (vp_guests). Không lưu danh sách công khai trên Firestore,
   nên máy khác không thấy và không vào được tài khoản Khách của máy này. */
const GUEST_STORAGE_KEY = "vp_guests";
const GUEST_PASSWORD_LEGACY = "Guest@12345";

let guestBtnOldHtml = null;

function normalizeGuestName(rawName) {
  return String(rawName || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function randomHex(bytesLen) {
  const bytes = new Uint8Array(bytesLen);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytesLen; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function makeGuestCredentials() {
  return {
    email: "g_" + randomHex(8) + "@guest.local",
    password: "Gk!" + randomHex(12)
  };
}

// Tài khoản Khách kiểu cũ (tên → email cố định, mật khẩu dùng chung): chỉ dùng
// để vào lại các gợi ý đã lưu từ trước.
function legacyGuestEmail(name) {
  const bytes = new TextEncoder().encode(name);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const b of bytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return (
    "g_" +
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    "@guest.local"
  );
}

function loadLocalGuests() {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((g) => g && typeof g.name === "string" && g.name.trim())
      : [];
  } catch (e) {
    return [];
  }
}

function writeLocalGuests(list) {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(list.slice(-30)));
  } catch (e) {}
}

function saveGuestRecord(record) {
  const name = String(record.name || "").trim().replace(/\s+/g, " ");
  const key = normalizeGuestName(name);
  const coso = normalizeGuestCoso(record.coso || FIREBASE_CAMPUS);
  const next = loadLocalGuests().filter((g) => {
    if (record.uid && g.uid === record.uid) return false;
    if (record.email && g.email === record.email) return false;
    return !(
      normalizeGuestName(g.name) === key &&
      normalizeGuestCoso(g.coso || "") === coso
    );
  });
  next.push({
    uid: record.uid || "",
    name,
    email: record.email || "",
    password: record.password || "",
    coso,
    createdAt: record.createdAt || Date.now()
  });
  writeLocalGuests(next);
  return next;
}

function removeGuestRecord(record) {
  const key = normalizeGuestName(record && record.name);
  const campus = normalizeGuestCoso((record && record.coso) || FIREBASE_CAMPUS);
  const next = loadLocalGuests().filter((g) => {
    if (record && record.uid && g.uid === record.uid) return false;
    if (record && record.email && g.email === record.email) return false;
    if (
      key &&
      normalizeGuestName(g.name) === key &&
      normalizeGuestCoso(g.coso || "") === campus
    ) {
      return false;
    }
    return true;
  });
  writeLocalGuests(next);
  return next;
}

function findLocalGuestByName(name, coso = FIREBASE_CAMPUS) {
  const key = normalizeGuestName(name);
  const campus = normalizeGuestCoso(coso || FIREBASE_CAMPUS);
  return (
    loadLocalGuests().find(
      (g) =>
        normalizeGuestName(g.name) === key &&
        normalizeGuestCoso(g.coso || "") === campus
    ) || null
  );
}

function renderSavedGuests(list) {
  if (!guestSaved || !guestSavedList) return;
  guestSavedList.textContent = "";
  const visible = list.filter(
    (g) => normalizeGuestCoso(g.coso || "") === FIREBASE_CAMPUS
  );
  if (!visible.length) {
    guestSaved.classList.add("hidden");
    return;
  }
  visible
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "vi"))
    .forEach((g) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "guest-saved-btn";
      btn.textContent = g.name;
      btn.title = "Vào lại tài khoản Khách " + g.name + (g.coso ? " (" + g.coso + ")" : "");
      btn.addEventListener("click", () => enterSavedGuest(g));
      guestSavedList.appendChild(btn);
    });
  guestSaved.classList.remove("hidden");
}

function loadSavedGuests() {
  renderSavedGuests(loadLocalGuests());
}

function setGuestBtnBusy(busy, text) {
  if (!guestBtn) return;
  if (guestBtnOldHtml == null) guestBtnOldHtml = guestBtn.innerHTML;
  guestBtn.disabled = busy;
  guestBtn.innerHTML = busy
    ? '<span class="spinner" aria-hidden="true"></span> ' + text
    : guestBtnOldHtml;
}

function showGuestAuthError(e) {
  console.error(e);
  guestDisplayName = "";
  guestCosoChoice = "";
  const code = e && e.code ? e.code : "";
  if (code === "auth/operation-not-allowed") {
    setMsg(
      "Chưa bật đăng nhập Email/Password. Vào Firebase Console → Authentication → " +
        "Sign-in method → bật Email/Password, rồi thử lại.",
      "error"
    );
  } else if (code === "auth/user-disabled") {
    setMsg("Tài khoản Khách này đã bị khoá. Nhập tên khác để tạo tài khoản mới.", "error");
  } else {
    setMsgPlain("Không vào được bằng tài khoản Khách: " + (code || "không rõ mã lỗi") + ".", "error");
  }
}

async function enterSavedGuest(g) {
  const guestCampus = normalizeGuestCoso(g.coso || "");
  if (guestCampus !== FIREBASE_CAMPUS) {
    switchCampus(guestCampus);
    return false;
  }

  setMsg("");
  setGuestBtnBusy(true, "Đang vào...");
  guestDisplayName = g.name;
  guestCosoChoice = guestCampus;

  try {
    if (auth.currentUser) await signOut(auth);

    const email = g.email || legacyGuestEmail(g.name);
    const password = g.password || GUEST_PASSWORD_LEGACY;
    let cred;
    try {
      cred = await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
      const code = e && e.code ? e.code : "";
      if (
        code === "auth/invalid-login-credentials" ||
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found" ||
        code === "auth/invalid-email"
      ) {
        // Tài khoản cũ không còn dùng được (admin đã xoá / dữ liệu hỏng):
        // bỏ gợi ý này để người dùng tạo tài khoản Khách mới.
        removeGuestRecord(g);
        renderSavedGuests(loadLocalGuests());
        guestDisplayName = "";
        guestCosoChoice = "";
        setMsg(
          "Tài khoản Khách “" + g.name + "” không còn dùng được trên thiết bị này. Nhập tên để tạo tài khoản mới.",
          "error"
        );
        return false;
      }
      throw e;
    }

    await updateProfile(cred.user, { displayName: g.name });

    // Lưu lại (và bổ sung mật khẩu nếu là bản ghi cũ) để lần sau vào nhanh.
    saveGuestRecord({
      uid: cred.user.uid,
      name: g.name,
      email,
      password,
      coso: g.coso || guestCosoChoice
    });
    renderSavedGuests(loadLocalGuests());

    await routeUser(cred.user, true);
    return true;
  } catch (e) {
    showGuestAuthError(e);
    return false;
  } finally {
    setGuestBtnBusy(false);
  }
}

async function enterGuest(rawName) {
  const name = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!name) {
    setMsg("Nhập tên của bạn để tạo / vào tài khoản Khách.", "error");
    guestName.focus();
    return false;
  }
  if (name.length > 60) {
    setMsg("Tên quá dài. Vui lòng nhập tối đa 60 ký tự.", "error");
    guestName.focus();
    return false;
  }

  const campus = normalizeGuestCoso(guestCosoEl ? guestCosoEl.value : "");
  if (campus !== FIREBASE_CAMPUS) {
    switchCampus(campus);
    return false;
  }

  // Cùng tên trên chính thiết bị này → vào lại tài khoản đã tạo trước đó.
  const saved = findLocalGuestByName(name, campus);
  if (saved) return enterSavedGuest(saved);

  setMsg("");
  setGuestBtnBusy(true, "Đang tạo tài khoản...");
  guestDisplayName = name;
  guestCosoChoice = campus;

  try {
    if (auth.currentUser) await signOut(auth);

    const { email, password } = makeGuestCredentials();
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });

    // Lưu tài khoản Khách vào riêng thiết bị này (không ghi danh sách công khai).
    saveGuestRecord({
      uid: cred.user.uid,
      name,
      email: cred.user.email || email,
      password,
      coso: campus
    });
    renderSavedGuests(loadLocalGuests());

    await routeUser(cred.user, true);
    return true;
  } catch (e) {
    showGuestAuthError(e);
    return false;
  } finally {
    setGuestBtnBusy(false);
  }
}

if (guestName) {
  guestName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") enterGuest(guestName.value);
  });
}

guestBtn.addEventListener("click", () => enterGuest(guestName.value));

/* ---------- Kiểm tra lại trạng thái duyệt ---------- */
refreshBtn.addEventListener("click", async () => {
  refreshBtn.disabled = true;
  const old = refreshBtn.innerHTML;
  refreshBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Đang kiểm tra...';
  try {
    const user = auth.currentUser;
    if (!user) {
      showLogin();
      return;
    }
    routing = false; // cho phép chạy lại
    await routeUser(user, true);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.innerHTML = old;
  }
});

/* ---------- Đăng xuất ---------- */
logoutBtn.addEventListener("click", async () => {
  await logout();
});

/* ---------- Theo dõi trạng thái đăng nhập ---------- */
onAuthStateChanged(auth, (user) => {
  routeUser(user);
});

/* ---------- Sáng / tối ---------- */
function renderThemeIcon() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  themeToggle.innerHTML = window.appIcon(dark ? "sun" : "moon");
}

themeToggle.addEventListener("click", () => {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  applyTheme(dark ? "light" : "dark");
  renderThemeIcon();
});

applyTheme(getTheme());
renderThemeIcon();
loadSavedGuests();
