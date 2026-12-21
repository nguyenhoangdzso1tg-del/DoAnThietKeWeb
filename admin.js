/* =========================================================
   QUẢN TRỊ NGƯỜI DÙNG — duyệt, gán cơ sở, phân quyền
   ========================================================= */
import { auth, db, FIREBASE_CAMPUS } from "./firebase.js";
import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
import {
  requireApproved,
  ROLE_LABEL,
  DEFAULT_AVATAR,
  HARD_ADMIN_EMAIL,
  isHardAdminProfile
} from "./app-auth.js";
import { markOnline, listenPresence, isPresenceOnline } from "./presence.js";

const profile = await requireApproved({
  requireRole: ["admin"],
  requireCoso: false
});

let allUsers = [];
let loading = false;
let presenceByUser = new Map();
let stopPresenceListener = null;
let presenceRefreshTimer = null;

function ask(message, options) {
  if (typeof window.uiConfirm === "function") return window.uiConfirm(message, options);
  return Promise.resolve(window.confirm(message));
}

/* Admin tối cao: vai trò luôn là Admin, chỉ tự đổi được cơ sở */
function isHardAdmin(u) {
  return isHardAdminProfile(u);
}
function isHardAdminSelf() {
  return isHardAdminProfile(profile);
}
function isLockedHardAdmin(u) {
  return isHardAdmin(u) && !isHardAdminSelf();
}

const listEl = document.getElementById("userList");
const searchInput = document.getElementById("searchInput");
const filterStatus = document.getElementById("filterStatus");
const refreshBtn = document.getElementById("refreshBtn");
const toastEl = document.getElementById("toast");

if (profile) {
  init();
}

function init() {
  initPresence();

  refreshBtn.addEventListener("click", loadUsers);
  searchInput.addEventListener("input", render);
  filterStatus.addEventListener("change", render);

  listEl.addEventListener("change", async (e) => {
    const el = e.target;
    const card = el.closest(".user-card");
    if (!card) return;
    const uid = card.dataset.uid;
    const user = allUsers.find((u) => u.id === uid);
    if (!user) return;

    if (el.dataset.action === "role") {
      const newRole = el.value;
      if (isHardAdmin(user)) {
        showToast("Vai trò của admin tối cao luôn là Admin — chỉ đổi được cơ sở.", true);
        render();
        return;
      }
      if (user.role === "admin" && !isHardAdminSelf()) {
        showToast("Chỉ admin tối cao mới được đổi vai trò của admin khác.", true);
        render();
        return;
      }
      const roleName = { admin: "Admin", manager: "Quản lí", user: "Người dùng" };
      const name = user.displayName || user.email || uid;
      const ok = await ask(
        "Đổi vai trò của " + name + " từ " + (roleName[user.role] || user.role) +
        " sang " + (roleName[newRole] || newRole) + "?",
        { title: "Xác nhận đổi vai trò", okText: "Đổi vai trò" }
      );
      if (!ok) {
        render();
        return;
      }
      await saveUser(uid, { role: newRole }, "Đã đổi vai trò");
    }

  });

  listEl.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const card = btn.closest(".user-card");
    if (!card) return;
    const uid = card.dataset.uid;
    const user = allUsers.find((u) => u.id === uid);
    if (!user) return;

    if (btn.dataset.action === "approve") {
      await saveUser(
        uid,
        { approved: true, rejected: false, coso: FIREBASE_CAMPUS },
        "Đã duyệt tài khoản"
      );
    }

    if (btn.dataset.action === "reject") {
      if (uid === profile.id) {
        showToast("Không thể tự từ chối tài khoản của mình.", true);
        return;
      }
      if (user.role === "admin" && !isHardAdminSelf()) {
        showToast("Chỉ admin tối cao mới được thu hồi admin khác.", true);
        return;
      }
      if (!(await ask("Từ chối / thu hồi quyền truy cập của " + (user.displayName || user.email || uid) + "?", {
        title: "Từ chối người dùng", okText: "Từ chối", danger: true
      }))) {
        return;
      }
      await saveUser(
        uid,
        { approved: false, rejected: true },
        "Đã từ chối tài khoản"
      );
    }

    if (btn.dataset.action === "delete") {
      if (uid === profile.id) {
        showToast("Không thể xoá hồ sơ của chính mình.", true);
        return;
      }
      const deleteNote = user.isGuest
        ? "Tài khoản Khách sẽ bị khoá theo uid; gợi ý đã lưu trên máy của người đó sẽ tự biến mất khi đăng nhập lại."
        : "Tài khoản Google vẫn tồn tại; nếu người này đăng nhập lại sẽ được tạo hồ sơ mới ở trạng thái chờ duyệt.";
      if (
        !(await ask(
          "Xoá hồ sơ của " + (user.displayName || user.email || uid) + " khỏi Firestore?\n\n" +
            deleteNote,
          { title: "Xóa hồ sơ", okText: "Xóa", danger: true }
        ))
      ) {
        return;
      }
      await removeUser(uid);
    }
  });

  loadUsers();
}

/* ---------- Trạng thái online (chấm xanh / xám trên avatar) ---------- */
function initPresence() {
  const userId = profile.id || (window.currentUser && window.currentUser.uid) || "";
  const coso = profile.coso || FIREBASE_CAMPUS;
  const displayName = String(profile.displayName || profile.email || "").trim() || "Quản trị viên";

  markOnline(userId, displayName, coso);

  if (stopPresenceListener) stopPresenceListener();
  stopPresenceListener = listenPresence(coso, (list) => {
    presenceByUser = new Map(list.map((item) => [item.userId, item.lastSeen]));
    updatePresenceDots();
  });

  // Tự làm mới chấm online/offline khi không có snapshot mới (hết hạn 5 phút).
  if (!presenceRefreshTimer) {
    presenceRefreshTimer = setInterval(updatePresenceDots, 30000);
  }
}

function presenceDotHtml(u) {
  const online = isPresenceOnline(presenceByUser.get(u.id));
  const label = online ? "Đang online" : "Ngoại tuyến";
  return (
    '<span class="presence-dot ' + (online ? "is-online" : "is-offline") + '"' +
      ' data-presence-uid="' + escapeAttr(u.id) + '"' +
      ' role="img" aria-label="' + label + '" title="' + label + '"></span>'
  );
}

function updatePresenceDots() {
  const now = Date.now();
  document.querySelectorAll(".presence-dot[data-presence-uid]").forEach((dot) => {
    const uid = dot.getAttribute("data-presence-uid");
    const online = isPresenceOnline(presenceByUser.get(uid), now);
    dot.classList.toggle("is-online", online);
    dot.classList.toggle("is-offline", !online);
    const label = online ? "Đang online" : "Ngoại tuyến";
    dot.title = label;
    dot.setAttribute("aria-label", label);
  });
}

/* ---------- Tải dữ liệu ---------- */
async function loadUsers() {
  if (loading) return;
  loading = true;
  refreshBtn.disabled = true;
  refreshBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Đang tải...';

  try {
    const snap = await getDocs(collection(db, "users"));
    allUsers = [];
    snap.forEach((d) => {
      allUsers.push({ id: d.id, ...d.data() });
    });

    allUsers.sort((a, b) => {
      const pa = statusPriority(a);
      const pb = statusPriority(b);
      if (pa !== pb) return pa - pb;
      return timeOf(b.createdAt) - timeOf(a.createdAt);
    });

    render();
  } catch (e) {
    console.error(e);
    listEl.innerHTML =
      '<div class="empty">Lỗi tải danh sách: ' +
      escapeHtml(e.message || String(e)) +
      "</div>";
    showToast("Tải thất bại: " + (e.message || e), true);
  } finally {
    loading = false;
    refreshBtn.disabled = false;
    refreshBtn.innerHTML = window.appIcon("rotate") + " Tải lại";
  }
}

function statusPriority(u) {
  if (u.rejected === true) return 2;
  if (u.approved === true) return 3;
  return 1; // chờ duyệt
}

function timeOf(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

function formatTime(ts) {
  const ms = timeOf(ts);
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("vi-VN");
  } catch (e) {
    return "—";
  }
}

function statusOf(u) {
  if (u.rejected === true) return "rejected";
  if (u.approved === true) return "approved";
  return "pending";
}

/* ---------- Render ---------- */
function render() {
  const kw = normalize(searchInput.value);
  const statusFilter = filterStatus.value;

  const filtered = allUsers.filter((u) => {
    if (statusFilter === "guest") {
      if (u.isGuest !== true) return false;
    } else if (statusFilter && statusOf(u) !== statusFilter) {
      return false;
    }
    if (!kw) return true;
    const hay = normalize(
      [u.displayName, u.email, FIREBASE_CAMPUS, u.role, u.isGuest === true ? "khách guest" : ""].join(" ")
    );
    return hay.includes(kw);
  });

  renderStats();

  if (!filtered.length) {
    listEl.innerHTML =
      '<div class="empty"><span class="empty-icon" aria-hidden="true">' + window.appIcon("user-slash") + "</span>" +
      (allUsers.length
        ? "Không có người dùng nào khớp bộ lọc."
        : "Chưa có người dùng nào. Hãy đăng nhập bằng Google trên trang đăng nhập để tạo hồ sơ đầu tiên.") +
      "</div>";
    return;
  }

  listEl.innerHTML = filtered.map(cardHtml).join("");
}

function cardHtml(u) {
  const st = statusOf(u);
  const isSelf = u.id === profile.id;
  const hard = isHardAdmin(u);
  const locked = isLockedHardAdmin(u);
  const role = u.role || "user";

  // Admin thường không được đổi vai trò admin khác; chỉ admin tối cao được.
  const peerAdminLocked = role === "admin" && !isHardAdminSelf();

  // Vai trò bị khoá nếu là admin tối cao, hoặc là admin khác bị người thường nhìn vào.
  const roleAttrs = hard
    ? ' disabled title="Admin tối cao — vai trò luôn là Admin"'
    : peerAdminLocked
    ? ' disabled title="Chỉ admin tối cao mới được đổi vai trò của admin khác"'
    : "";

  // Các mục còn lại: admin khác không được sửa; chính admin tối cao đổi được cơ sở.
  const disabledAttrs = locked
    ? ' disabled title="Admin tối cao — chỉ chính tài khoản này được chỉnh"'
    : "";

  const lockedTag = isHardAdmin(u)
    ? '<span class="tag locked">Admin</span>'
    : "";
  const guestTag = u.isGuest === true
    ? '<span class="tag guest">Khách</span>'
    : "";

  const statusTag = isSelf || hard
    ? ""
    : st === "approved"
    ? '<span class="tag approved">' + window.appIcon("circle-check") + " Đã duyệt</span>"
    : st === "rejected"
    ? '<span class="tag rejected">' + window.appIcon("circle-xmark") + " Bị từ chối</span>"
    : '<span class="tag pending">' + window.appIcon("hourglass-half") + " Chờ duyệt</span>";
  const selfTag = isSelf && !hard
    ? '<span class="tag self">' + window.appIcon("user") + " Bạn</span>"
    : "";

  // Chỉ admin tối cao mới được chọn vai trò Admin trong giao diện.
  const roleChoices =
    isHardAdminSelf() || role === "admin"
      ? ["user", "manager", "admin"]
      : ["user", "manager"];

  const roleOptions = roleChoices
    .map(
      (r) =>
        '<option value="' +
        r +
        '"' +
        (role === r ? " selected" : "") +
        ">" +
        (ROLE_LABEL[r] || r) +
        "</option>"
    )
    .join("");

  const approveBtn =
    st === "approved"
      ? ""
      : '<button type="button" class="approve-btn" data-action="approve"' +
        disabledAttrs +
        '>' + window.appIcon("check") + " Duyệt</button>";

  // Ẩn hẳn Thu hồi/Xoá với chính mình, admin tối cao và admin cùng cấp.
  // Chỉ hiện với người ở dưới cấp (manager/user), hoặc khi admin tối cao quản lí.
  const hidePeerActions = hard || peerAdminLocked;

  const rejectBtn =
    st === "approved" && !isSelf && !hidePeerActions
      ? '<button type="button" class="reject-btn" data-action="reject">' + window.appIcon("lock") + " Thu hồi</button>"
      : "";

  const deleteBtn =
    isSelf || hidePeerActions
      ? ""
      : '<button type="button" class="delete-btn" data-action="delete">' + window.appIcon("trash-can") + " Xoá</button>";

  return (
    '<div class="user-card ' + st + '" data-uid="' + escapeAttr(u.id) + '">' +
      '<div class="user-main">' +
        '<span class="u-avatar-wrap">' +
          '<img class="u-avatar" src="' + escapeAttr(u.photoURL || DEFAULT_AVATAR) + '" alt="Avatar">' +
          presenceDotHtml(u) +
        "</span>" +
        '<div class="u-info">' +
          '<div class="u-name">' +
            '<div class="u-tags">' + statusTag + selfTag + lockedTag + guestTag + '</div>' +
            '<div class="u-display-name">' + escapeHtml(u.displayName || "Người dùng") + '</div>' +
          "</div>" +
          // ⭐ Không hiển thị dòng email của Admin tối cao với bất kỳ ai
          // (tránh admin thường nhìn thấy, kể cả dòng "ẩn để bảo mật").
          (hard
            ? ""
            : '<div class="u-email">' + escapeHtml(u.email || "(không có email)") + "</div>") +
          '<div class="u-meta">Tạo lúc: ' + escapeHtml(formatTime(u.createdAt)) +
            " · UID: " + escapeHtml(u.id.slice(0, 10)) + "…" +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="u-controls">' +
        '<div class="ctrl">' +
          "<label>Vai trò</label>" +
          '<select data-action="role"' + roleAttrs + ">" + roleOptions + "</select>" +
        "</div>" +
        '<div class="ctrl">' +
          "<label>Cơ sở</label>" +
          '<div class="coso-info" title="Cơ sở cố định của project này">' +
            escapeHtml(FIREBASE_CAMPUS) +
          "</div>" +
        "</div>" +
        approveBtn +
        rejectBtn +
        deleteBtn +
      "</div>" +
    "</div>"
  );
}

function renderStats() {
  const pending = allUsers.filter((u) => statusOf(u) === "pending").length;
  const approved = allUsers.filter((u) => statusOf(u) === "approved").length;
  const admins = allUsers.filter((u) => u.role === "admin").length;
  const guests = allUsers.filter((u) => u.isGuest === true).length;

  document.getElementById("statTotal").textContent = allUsers.length;
  document.getElementById("statPending").textContent = pending;
  document.getElementById("statApproved").textContent = approved;
  document.getElementById("statAdmin").textContent = admins;
  document.getElementById("statGuest").textContent = guests;
}

/* ---------- Lưu / xoá ---------- */
async function saveUser(uid, patch, successText) {
  const user = allUsers.find((u) => u.id === uid);
  if (!user) return;

  if ("coso" in patch && patch.coso !== FIREBASE_CAMPUS) {
    showToast("Project này chỉ thuộc cơ sở " + FIREBASE_CAMPUS + ".", true);
    render();
    return;
  }

  if (isHardAdmin(user) && "role" in patch && patch.role !== "admin") {
    showToast("Vai trò của admin tối cao luôn là Admin — chỉ đổi được cơ sở.", true);
    render();
    return;
  }

  if (
    user.role === "admin" &&
    !isHardAdminSelf() &&
    "role" in patch &&
    patch.role !== "admin"
  ) {
    showToast("Chỉ admin tối cao mới được đổi vai trò của admin khác.", true);
    render();
    return;
  }

  if (
    user.role === "admin" &&
    !isHardAdminSelf() &&
    ("approved" in patch || "rejected" in patch)
  ) {
    showToast("Chỉ admin tối cao mới được thu hồi admin khác.", true);
    render();
    return;
  }

  if (isLockedHardAdmin(user)) {
    showToast("Không thể chỉnh sửa admin tối cao (" + HARD_ADMIN_EMAIL + ").", true);
    render();
    return;
  }

  try {
    await updateDoc(doc(db, "users", uid), {
      ...patch,
      updatedAt: serverTimestamp()
    });

    Object.assign(user, patch);
    allUsers.sort((a, b) => {
      const pa = statusPriority(a);
      const pb = statusPriority(b);
      if (pa !== pb) return pa - pb;
      return timeOf(b.createdAt) - timeOf(a.createdAt);
    });

    render();
    showToast(successText + ": " + (user.displayName || user.email || uid));
  } catch (e) {
    console.error(e);
    showToast("Lưu thất bại: " + (e.message || e), true);
    render();
  }
}

async function removeUser(uid) {
  const user = allUsers.find((u) => u.id === uid);

  if (uid === profile.id) {
    showToast("Không thể xoá hồ sơ của chính mình.", true);
    return;
  }

  if (isLockedHardAdmin(user)) {
    showToast("Không thể xoá admin tối cao (" + HARD_ADMIN_EMAIL + ").", true);
    render();
    return;
  }

  if (user.role === "admin" && !isHardAdminSelf()) {
    showToast("Chỉ admin tối cao mới được xoá admin khác.", true);
    render();
    return;
  }

  try {
    // Khoá uid của tài khoản Khách để nó không tự tạo hồ sơ lại khi tải trang.
    if (user.isGuest === true) {
      try {
        await setDoc(doc(db, "blockedUsers", uid), {
          uid,
          displayName: user.displayName || "",
          blockedAt: serverTimestamp()
        });
      } catch (e) {
        console.warn("Không ghi được danh sách khoá (cần publish rules mới):", e);
      }
    }

    // Xoá luôn tên khỏi danh sách nút "vào nhanh" trên trang đăng nhập.
    if (user.isGuest === true) {
      try {
        await deleteDoc(doc(db, "guestAccounts", uid));
      } catch (e) {
        console.warn("Không xoá được tên khỏi danh sách Khách:", e);
      }
    }

    await deleteDoc(doc(db, "users", uid));
    allUsers = allUsers.filter((u) => u.id !== uid);
    render();
    showToast("Đã xoá hồ sơ: " + (user?.displayName || user?.email || uid));
  } catch (e) {
    console.error(e);
    showToast("Xoá thất bại: " + (e.message || e), true);
  }
}

/* ---------- Tiện ích ---------- */
function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

let toastTimer = null;
function showToast(text, isError) {
  toastEl.textContent = text;
  toastEl.className = "toast show" + (isError ? " err" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
  }, 3200);
}
