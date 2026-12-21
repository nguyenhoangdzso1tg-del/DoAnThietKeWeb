import { db, auth } from "./firebase.js";
import {
  requireApproved,
  canManage,
  isAdmin,
  applyProfileUI
} from "./app-auth.js";
import { loadXlsx } from "./excel.js";
import { markProfileOnline } from "./presence.js";
import {
  collection,
  onSnapshot,
  doc,
  getDoc,
  query,
  orderBy,
  limit,
  where,
  getDocs,
  writeBatch,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

/* ===== XÁC THỰC & QUYỀN ===== */
const profile = await requireApproved();
if (!profile) {
  // requireApproved đã chuyển trang hoặc hiện thông báo — dừng module tại đây
  await new Promise(() => {});
}

// Đánh dấu đang online (hiện chấm xanh trong danh sách quản trị)
markProfileOnline(profile);

/* ===== CƠ SỞ (Chu Văn An / Mạc Cửu) — mọi truy vấn đều lọc theo cơ sở ===== */
const CFG = window.APP_CONFIG || {};
const COSO_CVA = CFG.COSO_CVA || "Chu Văn An";
const COSO_MC = CFG.COSO_MC || "Mạc Cửu";
const COSO = profile.coso || localStorage.getItem("coso") || "";
const canDelete = canManage(profile);

applyProfileUI(profile);

function notify(message, type) {
  if (typeof window.uiToast === "function") window.uiToast(message, type);
  else console.log("[thông báo]", message);
}
async function ask(message, options) {
  if (typeof window.uiConfirm === "function") return window.uiConfirm(message, options);
  return Promise.resolve(window.confirm(message));
}

const cosoTitle = document.getElementById("cosoTitle");
if (cosoTitle) cosoTitle.textContent = "Cơ sở " + COSO;

function getCosoLabel() {
  return COSO ? "Cơ sở " + COSO : "";
}

let allData = [];
// Mỗi lần xóa là một entry riêng: id -> { item, timer, committing }.
// Map giữ thứ tự thêm → Hoàn tác đúng bản ghi cuối, không timer nào bị "mồ côi".
const pendingDeletes = new Map();
// Các id đang chờ xóa thật, dùng để onSnapshot không làm dòng nhảy lại.
const pendingDeletedIds = new Set();
let toastHideTimeout = null;
const tbody = document.getElementById("list");

/* ===== MULTI-SELECT STATE ===== */
let isSelectMode = false;
let selectedIds = new Set();
let filteredCache = null; // dữ liệu đúng 1 ngày đã lọc (từ Firebase)

/* Ẩn nút Thao tác khi không có thao tác nào khả dụng. */
function updateActionMenu() {
  const menu = document.getElementById("actionMenu");
  if (!menu) return;
  const list = menu.querySelector(".u-menu-list");
  if (!list) return;
  const anyVisible = Array.from(list.children).some(el =>
    el.hidden !== true && window.getComputedStyle(el).display !== "none"
  );
  menu.style.display = anyVisible ? "" : "none";
}

/* ===== CHỈ ADMIN / QUẢN LÍ MỚI ĐƯỢC XÓA ===== */
const btnTrash = document.getElementById("btnTrash");
if (btnTrash) btnTrash.style.display = canDelete ? "inline-flex" : "none";

const canDeleteMonth = isAdmin(profile);

// ⭐ Hiển thị hàng "Admin Actions" (Xuất/Xóa tháng + Thao tác) cho Admin
const adminActions = document.getElementById("adminActions");
if (adminActions) {
  adminActions.style.display = canDeleteMonth ? "flex" : "none";
}

// Sao lưu bản ghi sang violationsTrash trước khi xóa bản gốc.
function trashPayload(item, scope) {
  const data = { ...item };
  delete data.id;
  return {
    ...data,
    originalId: item.id,
    deletedAt: serverTimestamp(),
    deletedBy: (auth.currentUser && auth.currentUser.uid) || profile.id || "",
    deletedByEmail: (auth.currentUser && auth.currentUser.email) || profile.email || "",
    deleteScope: scope
  };
}

// Người dùng thường: bỏ hẳn cột Thao tác và mọi điều khiển chọn/xóa.
if (!canDelete) {
  const thActions = document.getElementById("thActions");
  if (thActions) thActions.remove();
  ["selectAllWrap", "btnConfirmDelete", "btnCancelSelect", "btnTrash"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  });
}
updateActionMenu();

const q = query(
  collection(db, "violations"),
  where("coso", "==", COSO),
  orderBy("createdAt", "desc"),
  limit(200)
);

function sortByCreatedDesc(list) {
  return list.sort((a, b) => {
    const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
    const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
    return tb - ta;
  });
}

onSnapshot(q, (snapshot) => {
  const snapItems = [];
  snapshot.forEach(d => {
    snapItems.push({ id: d.id, ...d.data() });
  });

  // Bỏ các bản ghi đang chờ xóa (đang hiện toast Hoàn tác / chờ Firebase xác nhận)
  allData = sortByCreatedDesc(
    snapItems.filter(v => !pendingDeletedIds.has(v.id))
  );

  // Đang lọc ngày: làm mới filteredCache từ snapshot
  // → bản ghi MỚI của ngày này hiện ngay, bản ghi cũ nằm ngoài 200 bản gần nhất vẫn giữ nguyên
  if (isFiltering && filteredCache) {
    const byId = new Map(filteredCache.map(v => [v.id, v]));
    snapItems
      .filter(v => v.ngay === currentFilterDate && !pendingDeletedIds.has(v.id))
      .forEach(v => byId.set(v.id, v));
    filteredCache = sortByCreatedDesc([...byId.values()]);
  }

  // Giữ lại selectedIds còn tồn tại (kể cả bản ghi trong ngày đang lọc)
  const existingIds = new Set(allData.map(v => v.id));
  if (filteredCache) filteredCache.forEach(v => existingIds.add(v.id));
  selectedIds = new Set([...selectedIds].filter(id => existingIds.has(id)));
  updateSelectedCount();

  renderTable(getCurrentDisplayData());
}, (err) => {
  console.error("Lỗi tải danh sách:", err);
  notify(
    "Lỗi tải danh sách.\nNếu Firebase yêu cầu tạo index, mở link trong Console (F12) và chạy lại.\n" +
    (err.message || err)
  );
});

/* ===== SINGLE DELETE (giữ nguyên ask() + sao lưu cùng batch) ===== */
function showUndoToast() {
  if (!canDelete) return; // người dùng thường không có nút xóa / hủy
  const toast = document.getElementById("undoToast");
  if (!toast) return;
  toast.style.display = "block";
  if (toastHideTimeout) clearTimeout(toastHideTimeout);
  toastHideTimeout = setTimeout(() => {
    toast.style.display = "none";
    toastHideTimeout = null;
  }, 8000);
}

function hideUndoToast() {
  const toast = document.getElementById("undoToast");
  if (toast) toast.style.display = "none";
  if (toastHideTimeout) {
    clearTimeout(toastHideTimeout);
    toastHideTimeout = null;
  }
}

// Khôi phục 1 dòng (xóa lỗi hoặc Hoàn tác), cả khi đang lọc theo ngày.
function restoreDeletedRow(item) {
  if (!item) return;
  if (!allData.some(v => v.id === item.id)) allData.unshift(item);
  if (filteredCache && item.ngay === currentFilterDate &&
      !filteredCache.some(v => v.id === item.id)) {
    filteredCache.unshift(item);
  }
  renderTable(getCurrentDisplayData());
}

// Gửi lệnh xóa thật: sao lưu violationsTrash + xóa violations trong cùng batch.
async function commitSingleDelete(id) {
  const entry = pendingDeletes.get(id);
  if (!entry || entry.committing) return; // đã Hoàn tác hoặc đang gửi
  entry.committing = true;
  if (entry.timer) clearTimeout(entry.timer);

  const item = entry.item;
  let failed = false;
  try {
    if (!item) throw new Error("Không tìm thấy bản ghi để sao lưu.");
    const batch = writeBatch(db);
    batch.set(doc(db, "violationsTrash", id), trashPayload(item, "single"));
    batch.delete(doc(db, "violations", id));
    await batch.commit();
  } catch (e) {
    failed = true;
    console.error("Lỗi xóa vi phạm:", e);
    notify(
      "Xóa thất bại: " + ((e && (e.message || e.code)) || e) +
      ". Bản ghi đã được khôi phục.\n" +
      "Kiểm tra quyền của tài khoản và đảm bảo firestore.rules (rule delete của " +
      "/violations và rule create của /violationsTrash) đã được dán và Publish " +
      "trong Firebase Console.",
      "error"
    );
  } finally {
    pendingDeletes.delete(id);
    pendingDeletedIds.delete(id);
  }

  if (failed) restoreDeletedRow(item);
  if (pendingDeletes.size === 0) hideUndoToast();
  else showUndoToast(); // vẫn còn lần xóa khác đang chờ
}

function attachDeleteEvents() {
  document.querySelectorAll(".btn-delete").forEach(btn => {
    btn.onclick = async () => {
      if (!canDelete) return;
      const id = btn.dataset.id;

      if (!(await ask("Bạn có chắc muốn xóa vi phạm này?", {
        title: "Xóa vi phạm", okText: "Xóa", danger: true
      }))) return;

      // Tìm item trong allData HOẶC filteredCache (khi đang lọc)
      let item = allData.find(v => v.id === id);
      if (!item && filteredCache) {
        item = filteredCache.find(v => v.id === id);
      }
      if (!item) {
        notify("Không tìm thấy bản ghi để xóa. Vui lòng tải lại trang.");
        return;
      }

      // Đánh dấu "đang chờ xóa" để snapshot không làm bản ghi nhảy lại
      // trong lúc đang hiện toast Hoàn tác.
      pendingDeletedIds.add(id);
      pendingDeletes.set(id, { item, timer: null, committing: false });

      // Xóa khỏi allData
      allData = allData.filter(v => v.id !== id);
      // Xóa khỏi filteredCache nếu đang lọc
      if (filteredCache) {
        filteredCache = filteredCache.filter(v => v.id !== id);
      }
      selectedIds.delete(id);
      updateSelectedCount();
      renderTable(getCurrentDisplayData());

      // Mỗi lần xóa có timer riêng → không bị lần xóa sau đè / mồ côi.
      pendingDeletes.get(id).timer = setTimeout(() => commitSingleDelete(id), 8000);
      showUndoToast();
    };
  });
}

/* ===== SỬA NHANH VI PHẠM (admin / quản lí) ===== */
const EDIT_VIOLATION_OPTIONS = [
  "Đi trễ", "Mang dép", "Hút thuốc", "Sai đồng phục",
  "Không thẻ sinh viên", "Vắng có phép", "Vắng không phép", "Vắng chào cờ"
];

function pencilIcon() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute(
    "d",
    "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
  );
  svg.appendChild(path);
  return svg;
}

function patchViolationLocal(id, patch) {
  let changed = false;
  allData = allData.map(v => {
    if (v.id !== id) return v;
    changed = true;
    return { ...v, ...patch };
  });
  if (filteredCache) {
    filteredCache = filteredCache.map(v => {
      if (v.id !== id) return v;
      changed = true;
      return { ...v, ...patch };
    });
  }
  if (changed) {
    renderTable(getCurrentDisplayData());
    updateExportButton();
  }
}

function openEditViolation(item, trigger) {
  if (!canDelete || !item) return;
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const overlay = document.createElement("div");
  overlay.className = "edit-overlay";

  const form = document.createElement("form");
  form.className = "edit-box";
  form.setAttribute("role", "dialog");
  form.setAttribute("aria-modal", "true");
  form.setAttribute("aria-labelledby", "editTitle");
  form.noValidate = true;

  const title = document.createElement("h3");
  title.className = "edit-title";
  title.id = "editTitle";
  title.textContent = "Sửa nhanh vi phạm";

  const info = document.createElement("p");
  info.className = "edit-info";
  info.textContent = [item.hoTen, item.maSV, item.lop, item.ngay].filter(Boolean).join(" · ");

  const buoiLabel = document.createElement("label");
  buoiLabel.className = "edit-label";
  buoiLabel.htmlFor = "editBuoi";
  buoiLabel.textContent = "Buổi";
  const buoiSelect = document.createElement("select");
  buoiSelect.className = "edit-input";
  buoiSelect.id = "editBuoi";
  [["sang", "Sáng"], ["chieu", "Chiều"]].forEach(([value, label]) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    buoiSelect.appendChild(opt);
  });
  buoiSelect.value = normBuoi(item.buoi) === "CHIEU" ? "chieu" : "sang";

  const vpLabel = document.createElement("span");
  vpLabel.className = "edit-label";
  vpLabel.textContent = "Vi phạm";
  const chips = document.createElement("div");
  chips.className = "edit-chips";

  const tokens = String(item.vipham || "").split(",").map(s => s.trim()).filter(Boolean);
  const selected = new Set(tokens.filter(t => EDIT_VIOLATION_OPTIONS.includes(t)));
  const others = tokens.filter(t => !EDIT_VIOLATION_OPTIONS.includes(t));

  EDIT_VIOLATION_OPTIONS.forEach(labelText => {
    const chip = document.createElement("label");
    chip.className = "edit-chip";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = labelText;
    cb.checked = selected.has(labelText);
    chip.classList.toggle("is-checked", cb.checked);
    cb.addEventListener("change", () => chip.classList.toggle("is-checked", cb.checked));
    const span = document.createElement("span");
    span.textContent = labelText;
    chip.append(cb, span);
    chips.appendChild(chip);
  });

  const otherLabel = document.createElement("label");
  otherLabel.className = "edit-label";
  otherLabel.htmlFor = "editOther";
  otherLabel.textContent = "Khác (nhiều lỗi cách nhau bằng dấu phẩy)";
  const otherInput = document.createElement("input");
  otherInput.className = "edit-input";
  otherInput.id = "editOther";
  otherInput.type = "text";
  otherInput.maxLength = 300;
  otherInput.autocomplete = "off";
  otherInput.placeholder = "Ví dụ: nói chuyện, quậy";
  otherInput.value = others.join(", ");

  const errorEl = document.createElement("p");
  errorEl.className = "edit-error";
  errorEl.setAttribute("role", "alert");
  errorEl.hidden = true;

  const actions = document.createElement("div");
  actions.className = "edit-actions";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "edit-btn-cancel";
  cancelBtn.textContent = "Hủy";
  const saveBtn = document.createElement("button");
  saveBtn.type = "submit";
  saveBtn.className = "edit-btn-save";
  saveBtn.textContent = "Lưu";
  actions.append(cancelBtn, saveBtn);

  form.append(title, info, buoiLabel, buoiSelect, vpLabel, chips, otherLabel, otherInput, errorEl, actions);
  overlay.appendChild(form);
  document.body.appendChild(overlay);

  const firstCb = chips.querySelector("input");
  if (firstCb) firstCb.focus();

  let saving = false;
  function close() {
    if (saving) return;
    document.removeEventListener("keydown", onKey);
    overlay.remove();
    document.body.style.overflow = prevOverflow;
    if (trigger && trigger.isConnected && typeof trigger.focus === "function") trigger.focus();
  }
  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }
  document.addEventListener("keydown", onKey);
  overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
  cancelBtn.addEventListener("click", close);

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (saving) return;
    errorEl.hidden = true;

    const chosen = [...chips.querySelectorAll('input[type="checkbox"]')]
      .filter(cb => cb.checked)
      .map(cb => cb.value);
    const otherList = otherInput.value.split(",").map(s => s.trim()).filter(Boolean);
    const all = [...chosen, ...otherList];
    const vipham = all.join(", ");
    const buoi = buoiSelect.value === "chieu" ? "chieu" : "sang";

    if (all.length === 0) {
      errorEl.textContent = "Chọn hoặc nhập ít nhất một vi phạm.";
      errorEl.hidden = false;
      return;
    }
    if (vipham.length > 500) {
      errorEl.textContent = "Nội dung vi phạm quá dài (tối đa 500 ký tự).";
      errorEl.hidden = false;
      return;
    }
    const oldBuoi = normBuoi(item.buoi) === "CHIEU" ? "chieu" : "sang";
    if (vipham === String(item.vipham || "") && buoi === oldBuoi) {
      close();
      return;
    }

    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Đang lưu…";
    try {
      await updateDoc(doc(db, "violations", item.id), { vipham, buoi });
      item.vipham = vipham;
      item.buoi = buoi;
      patchViolationLocal(item.id, { vipham, buoi });
      notify("Đã cập nhật vi phạm.", "success");
      saving = false;
      close();
    } catch (err) {
      console.error("Lỗi sửa vi phạm:", err);
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "Lưu";
      errorEl.textContent = "Lưu thất bại: " + ((err && (err.message || err.code)) || err) +
        ". Kiểm tra quyền tài khoản và đã Publish firestore.rules mới chưa.";
      errorEl.hidden = false;
    }
  });
}

function attachEditEvents() {
  document.querySelectorAll(".btn-edit").forEach(btn => {
    btn.onclick = () => {
      if (!canDelete) return;
      const id = btn.dataset.id;
      let item = allData.find(v => v.id === id);
      if (!item && filteredCache) item = filteredCache.find(v => v.id === id);
      if (!item) {
        notify("Không tìm thấy bản ghi để sửa. Vui lòng tải lại trang.");
        return;
      }
      openEditViolation(item, btn);
    };
  });
}

// Cảnh báo khi rời trang trong lúc còn bản ghi chờ xóa (8 giây).
window.addEventListener("beforeunload", (e) => {
  if (pendingDeletes.size === 0) return;
  e.preventDefault();
  e.returnValue = ""; // cần để trình duyệt hiện hộp thoại xác nhận
});

// Nếu người dùng vẫn rời trang: gửi xóa sớm thay vì để timer bị hủy.
window.addEventListener("pagehide", () => {
  [...pendingDeletes.keys()].forEach(id => { commitSingleDelete(id); });
});

/* ===== MULTI-SELECT EVENTS ===== */
function attachSelectEvents() {
  document.querySelectorAll(".row-checkbox").forEach(cb => {
    cb.onchange = () => {
      const id = cb.dataset.id;
      if (cb.checked) {
        selectedIds.add(id);
        cb.closest("tr").classList.add("selected-row");
      } else {
        selectedIds.delete(id);
        cb.closest("tr").classList.remove("selected-row");
      }
      updateSelectedCount();
      syncSelectAllCheckbox();
    };
  });
}

function updateSelectedCount() {
  const el = document.getElementById("selectedCount");
  if (el) el.innerText = selectedIds.size;
}

function syncSelectAllCheckbox() {
  const headerCb = document.getElementById("selectAllHeader");
  const topCb = document.getElementById("selectAll");
  const rowCbs = document.querySelectorAll(".row-checkbox");
  if (!rowCbs.length) {
    if (headerCb) headerCb.checked = false;
    if (topCb) topCb.checked = false;
    return;
  }
  const allChecked = [...rowCbs].every(cb => cb.checked);
  if (headerCb) headerCb.checked = allChecked;
  if (topCb) topCb.checked = allChecked;
}

function getCurrentDisplayData() {
  if (isFiltering && filteredCache) {
    return filteredCache;
  }
  return allData;
}

/* ===== LỌC NHANH: khoảng ngày / lớp / loại vi phạm ===== */
let activeRange = null;   // 'today' | 'week' | 'month' | null
let extraLop = "";
let extraType = "";

function dateStr(d) {
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function applyExtraFilters(list) {
  const now = new Date();
  const today = dateStr(now);
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const week = dateStr(weekStart);
  const month = today.slice(0, 7);

  return (list || []).filter(v => {
    const ngay = String(v.ngay || "");
    if (activeRange === "today" && ngay !== today) return false;
    if (activeRange === "week" && (ngay < week || ngay > today)) return false;
    if (activeRange === "month" && ngay.slice(0, 7) !== month) return false;
    if (extraLop && String(v.lop || "") !== extraLop) return false;
    if (extraType && !String(v.vipham || "").includes(extraType)) return false;
    return true;
  });
}

function refreshFilterHandlers() {
  document.querySelectorAll("[data-range]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.range === activeRange);
  });
}

function populateLopOptions(list) {
  const select = document.getElementById("filterLop");
  if (!select) return;
  const current = select.value;
  const lops = [...new Set((list || []).map(v => String(v.lop || "")).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "vi"));
  select.textContent = "";
  const all = document.createElement("option");
  all.value = "";
  all.textContent = "Tất cả lớp";
  select.appendChild(all);
  lops.forEach(l => {
    const opt = document.createElement("option");
    opt.value = l;
    opt.textContent = l;
    select.appendChild(opt);
  });
  if (lops.includes(current)) select.value = current;
  else {
    select.value = "";
    extraLop = "";
  }
}

document.querySelectorAll("[data-range]").forEach(btn => {
  btn.addEventListener("click", () => {
    activeRange = activeRange === btn.dataset.range ? null : btn.dataset.range;
    refreshFilterHandlers();
    currentPage = 1;
    renderTable(getCurrentDisplayData());
  });
});

const filterLopEl = document.getElementById("filterLop");
if (filterLopEl) {
  filterLopEl.addEventListener("change", () => {
    extraLop = filterLopEl.value;
    currentPage = 1;
    renderTable(getCurrentDisplayData());
  });
}

const filterTypeEl = document.getElementById("filterType");
if (filterTypeEl) {
  filterTypeEl.addEventListener("change", () => {
    extraType = filterTypeEl.value;
    currentPage = 1;
    renderTable(getCurrentDisplayData());
  });
}

function renderTable(data) {
  tbody.innerHTML = "";
  populateLopOptions(data);
  refreshFilterHandlers();

  const filteredData = applyExtraFilters(data);
  const colCount = canDelete ? 12 : 11; // người dùng thường không có cột Thao tác

  if (filteredData.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${colCount}" class="empty">
          Không có vi phạm
        </td>
      </tr>
    `;
    updatePageInfo("Tổng 0 bản ghi");
    return;
  }

  let displayData = filteredData;

  // Chỉ phân trang khi "Tất cả"
  if (!isFiltering) {
    const start = (currentPage - 1) * perPage;
    const end = start + perPage;
    displayData = filteredData.slice(start, end);
  }

  displayData.forEach(v => {
    let time = "—";
    if (v.createdAt) {
      time = v.createdAt.toDate().toLocaleString("vi-VN");
    }

    const isChecked = selectedIds.has(v.id);
    const tr = document.createElement("tr");
    if (isChecked) tr.classList.add("selected-row");

    // Cột checkbox — dùng DOM property, không ghép id vào chuỗi HTML.
    const selectCell = document.createElement("td");
    selectCell.className = isSelectMode ? "col-select show" : "col-select";
    if (isSelectMode) {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "select-checkbox row-checkbox";
      cb.dataset.id = v.id;
      cb.checked = isChecked;
      selectCell.appendChild(cb);
    }
    tr.appendChild(selectCell);

    // Mọi giá trị từ Firestore đều đưa qua textContent → chặn stored XSS.
    // data-label dùng để hiển thị dạng thẻ trên điện thoại.
    [
      ["Mã SV", v.maSV],
      ["Họ tên", v.hoTen],
      ["Lớp", v.lop],
      ["Khóa", v.khoaHoc],
      ["Khoa", v.khoa],
      ["Ngày", v.ngay],
      ["Buổi", buoiLabel(v.buoi)],
      ["Vi phạm", v.vipham],
      ["Thời gian nhập", time],
      ["Người nhập", v.nguoiNhap || "—"]
    ].forEach(([label, value]) => {
      const td = document.createElement("td");
      td.dataset.label = label;
      const text = value == null ? "" : String(value);
      if (!text) td.classList.add("is-empty");
      const span = document.createElement("span");
      span.className = "cell-value";
      span.textContent = text;
      td.appendChild(span);
      tr.appendChild(td);
    });

    if (canDelete) {
      const actionCell = document.createElement("td");
      actionCell.dataset.label = "";
      const wrap = document.createElement("div");
      wrap.className = "row-actions";

      const editBtn = document.createElement("button");
      editBtn.className = "btn-edit";
      editBtn.type = "button";
      editBtn.title = "Sửa vi phạm";
      editBtn.dataset.id = v.id;
      editBtn.setAttribute("aria-label", "Sửa vi phạm của " + (v.hoTen || "sinh viên"));
      editBtn.appendChild(pencilIcon());
      wrap.appendChild(editBtn);

      const btn = document.createElement("button");
      btn.className = "btn-delete";
      btn.type = "button";
      btn.textContent = "X";
      btn.dataset.id = v.id;
      btn.setAttribute("aria-label", "Xóa vi phạm của " + (v.hoTen || "sinh viên"));
      wrap.appendChild(btn);

      actionCell.appendChild(wrap);
      tr.appendChild(actionCell);
    }

    tbody.appendChild(tr);
  });

    if (canDelete) {
      attachDeleteEvents();
      attachEditEvents();
    }
  if (isSelectMode) {
    attachSelectEvents();
    syncSelectAllCheckbox();
  }

  // Chỉ render pagination khi "Tất cả"
  if (!isFiltering) {
    renderPagination(filteredData.length);
  } else {
    document.getElementById("pagination").innerHTML = "";
    document.getElementById("paginationTop").innerHTML = "";
    updatePageInfo("Đang lọc: " + filteredData.length + " bản ghi · tất cả trên 1 trang");
  }
}

/* ===== FILTER (lấy đúng ngày từ Firebase, không chỉ 200 bản gần nhất) ===== */
document.getElementById("btnFilter").onclick = async () => {
  const date = document.getElementById("filterDate").value;
  if (!date) {
    notify("Chọn ngày cần lọc!");
    return;
  }

  isFiltering = true;
  currentFilterDate = date;
  currentPage = 1;
  // Không giữ chọn của ngày trước → tránh "Xóa đã chọn" đụng phải bản ghi đang ẩn
  selectedIds.clear();
  updateSelectedCount();

  try {
    const qf = query(
      collection(db, "violations"),
      where("coso", "==", COSO),
      where("ngay", "==", date)
    );
    const snap = await getDocs(qf);
    const filtered = [];
    snap.forEach(d => {
      filtered.push({ id: d.id, ...d.data() });
    });

    filtered.sort((a, b) => {
      if (!a.createdAt || !b.createdAt) return 0;
      return (b.createdAt.seconds || 0) - (a.createdAt.seconds || 0);
    });

    filteredCache = filtered;
    renderTable(filtered);
    updateExportButton();
  } catch (e) {
    console.error(e);
    notify(
      "Lỗi lọc ngày. Nếu Firebase yêu cầu tạo index, mở link trong Console (F12).\n" +
      (e.message || e)
    );
  }
};

document.getElementById("btnClear").onclick = () => {
  isFiltering = false;
  currentFilterDate = null;
  filteredCache = null;
  currentPage = 1;
  selectedIds.clear();
  updateSelectedCount();
  document.getElementById("filterDate").value = "";
  renderTable(allData);
  updateExportButton();
};

let currentFilterDate = null;
let currentPage = 1;
let perPage = 50;
let isFiltering = false;

function updatePageInfo(text) {
  const el = document.getElementById("pageInfo");
  if (el) el.textContent = text;
}

function renderPagination(totalItems) {
  const totalPages = Math.ceil(totalItems / perPage);
  updatePageInfo("Tổng " + totalItems + " bản ghi · Trang " + currentPage + "/" + Math.max(1, totalPages));

  const containerBottom = document.getElementById("pagination");
  const containerTop = document.getElementById("paginationTop");

  containerBottom.innerHTML = "";
  containerTop.innerHTML = "";

  if (totalPages <= 1) return;

  function createBtn(page, text = page) {
    const btn = document.createElement("button");
    btn.innerText = text;

    btn.onclick = () => {
      currentPage = page;
      renderTable(getCurrentDisplayData());
    };

    if (page === currentPage) {
      btn.style.background = "#2563eb";
      btn.style.color = "white";
    }

    return btn;
  }

  function render(container) {
    if (currentPage > 1) {
      container.appendChild(createBtn(currentPage - 1, "←"));
    }

    container.appendChild(createBtn(1));

    if (currentPage > 3) {
      const dot = document.createElement("span");
      dot.innerText = "...";
      container.appendChild(dot);
    }

    for (let i = currentPage - 1; i <= currentPage + 1; i++) {
      if (i > 1 && i < totalPages) {
        container.appendChild(createBtn(i));
      }
    }

    if (currentPage < totalPages - 2) {
      const dot = document.createElement("span");
      dot.innerText = "...";
      container.appendChild(dot);
    }

    if (totalPages > 1) {
      container.appendChild(createBtn(totalPages));
    }

    if (currentPage < totalPages) {
      container.appendChild(createBtn(currentPage + 1, "→"));
    }
  }

  render(containerTop);
  render(containerBottom);
}

const perPageSelect = document.getElementById("perPageSelect");
if (perPageSelect) {
  perPageSelect.addEventListener("change", () => {
    const n = Number(perPageSelect.value);
    perPage = n > 0 ? n : 50;
    currentPage = 1;
    renderTable(getCurrentDisplayData());
  });
}

/* ===== UNDO: Hoàn tác lần xóa gần nhất trong 8 giây ===== */
window.undoDelete = function () {
  if (pendingDeletes.size === 0) return;
  // Map giữ thứ tự chèn → phần tử cuối là lần xóa gần nhất.
  const [id, entry] = [...pendingDeletes.entries()].pop();
  if (entry.committing) {
    notify("Lệnh xóa của bản ghi này đã được gửi, không thể hoàn tác.");
    return;
  }

  if (entry.timer) clearTimeout(entry.timer);
  pendingDeletes.delete(id);
  pendingDeletedIds.delete(id);
  restoreDeletedRow(entry.item);

  if (pendingDeletes.size === 0) hideUndoToast();
  else showUndoToast();
};

const undoDeleteBtn = document.getElementById("undoDeleteBtn");
if (undoDeleteBtn) undoDeleteBtn.addEventListener("click", window.undoDelete);

/* ===== MULTI DELETE UI ===== */
function enterSelectMode() {
  if (!canDelete) return;
  isSelectMode = true;
  selectedIds.clear();
  updateSelectedCount();

  document.getElementById("btnTrash").classList.add("active");
  document.getElementById("btnConfirmDelete").classList.add("show");
  document.getElementById("btnCancelSelect").classList.add("show");
  document.getElementById("selectAllWrap").classList.add("show");
  document.getElementById("thSelect").classList.add("show");
  document.querySelectorAll(".col-select").forEach(el => el.classList.add("show"));

  renderTable(getCurrentDisplayData());
}

function exitSelectMode() {
  isSelectMode = false;
  selectedIds.clear();
  updateSelectedCount();

  document.getElementById("btnTrash").classList.remove("active");
  document.getElementById("btnConfirmDelete").classList.remove("show");
  document.getElementById("btnCancelSelect").classList.remove("show");
  document.getElementById("selectAllWrap").classList.remove("show");
  document.getElementById("thSelect").classList.remove("show");

  const headerCb = document.getElementById("selectAllHeader");
  const topCb = document.getElementById("selectAll");
  if (headerCb) headerCb.checked = false;
  if (topCb) topCb.checked = false;

  renderTable(getCurrentDisplayData());
}

document.getElementById("btnTrash").onclick = () => {
  if (isSelectMode) {
    exitSelectMode();
  } else {
    enterSelectMode();
  }
};

document.getElementById("btnCancelSelect").onclick = () => {
  exitSelectMode();
};

/* Chọn tất cả (header + top) */
function toggleSelectAll(checked) {
  const rowCbs = document.querySelectorAll(".row-checkbox");
  rowCbs.forEach(cb => {
    cb.checked = checked;
    const id = cb.dataset.id;
    if (checked) {
      selectedIds.add(id);
      cb.closest("tr").classList.add("selected-row");
    } else {
      selectedIds.delete(id);
      cb.closest("tr").classList.remove("selected-row");
    }
  });
  updateSelectedCount();
  const headerCb = document.getElementById("selectAllHeader");
  const topCb = document.getElementById("selectAll");
  if (headerCb) headerCb.checked = checked;
  if (topCb) topCb.checked = checked;
}

document.getElementById("selectAllHeader").onchange = (e) => {
  toggleSelectAll(e.target.checked);
};
document.getElementById("selectAll").onchange = (e) => {
  toggleSelectAll(e.target.checked);
};

/* Xóa nhiều đã chọn */
document.getElementById("btnConfirmDelete").onclick = async () => {
  if (!canDelete) return;
  if (selectedIds.size === 0) {
    notify("Chưa chọn vi phạm nào!");
    return;
  }

  const count = selectedIds.size;
  if (!(await ask(`Bạn có chắc muốn xóa ${count} vi phạm đã chọn?`, {
    title: "Xóa nhiều", okText: "Xóa", danger: true
  }))) return;

  const idsToDelete = [...selectedIds];
  const delSet = new Set(idsToDelete);

  // Lấy dữ liệu gốc để sao lưu sang violationsTrash.
  const itemsToDelete = [];
  for (const id of idsToDelete) {
    let item = allData.find(v => v.id === id);
    if (!item && filteredCache) item = filteredCache.find(v => v.id === id);
    if (!item) {
      try {
        const snap = await getDoc(doc(db, "violations", id));
        if (snap.exists()) item = { id: snap.id, ...snap.data() };
      } catch (e) {
        console.warn("Không đọc được bản ghi trước khi xóa:", id, e);
      }
    }
    if (item) itemsToDelete.push(item);
  }

  // Xóa tạm trên UI
  allData = allData.filter(v => !delSet.has(v.id));
  // Cập nhật filteredCache nếu đang lọc
  if (filteredCache) {
    filteredCache = filteredCache.filter(v => !delSet.has(v.id));
  }
  // Tránh snapshot làm các bản ghi hiện lại trước khi Firebase xác nhận xóa
  idsToDelete.forEach(id => pendingDeletedIds.add(id));
  selectedIds.clear();
  updateSelectedCount();
  renderTable(getCurrentDisplayData());

  // Xóa thật trên Firebase: sao lưu + xóa trong cùng batch (200 bản ghi/lô).
  // failedFrom = vị trí lô bắt đầu lỗi; các lô trước đó đã xóa xong.
  let failedFrom = itemsToDelete.length;
  try {
    const BATCH = 200;
    for (let i = 0; i < itemsToDelete.length; i += BATCH) {
      failedFrom = i;
      const chunk = itemsToDelete.slice(i, i + BATCH);
      const batch = writeBatch(db);
      chunk.forEach(item => {
        batch.set(
          doc(db, "violationsTrash", item.id),
          trashPayload(item, "selected")
        );
        batch.delete(doc(db, "violations", item.id));
      });
      await batch.commit();
    }
    failedFrom = itemsToDelete.length;
  } catch (err) {
    console.error("Lỗi xóa nhiều:", err);
    // Lô lỗi (và các lô sau chưa chạy) chưa bị xóa → đưa lại vào giao diện.
    const failedItems = itemsToDelete.slice(failedFrom);
    failedItems.forEach(item => {
      if (!allData.some(v => v.id === item.id)) allData.push(item);
      if (filteredCache && item.ngay === currentFilterDate &&
          !filteredCache.some(v => v.id === item.id)) {
        filteredCache.push(item);
      }
    });
    allData = sortByCreatedDesc(allData);
    if (filteredCache) filteredCache = sortByCreatedDesc(filteredCache);
    renderTable(getCurrentDisplayData());
    notify("Có lỗi khi xóa " + failedItems.length + " bản ghi. Các bản ghi chưa xóa được vẫn được giữ lại — thử lại sau.", "error");
  } finally {
    // Bản ghi xóa lỗi (nếu có) đã được khôi phục ở trên; snapshot kế tiếp sẽ đồng bộ lại.
    idsToDelete.forEach(id => pendingDeletedIds.delete(id));
  }

  exitSelectMode();
};
/* ===== ⭐ XUẤT EXCEL CẢ THÁNG (Admin/Quản lí) ===== */
document.getElementById("btnExportMonth").onclick = async () => {
  if (!canDeleteMonth) {
    notify("Chỉ admin/quản lí được xuất Excel cả tháng.");
    return;
  }
  
  const m = document.getElementById("filterMonth").value;
  if (!m) {
    notify("Chọn tháng cần xuất Excel (ô bên cạnh), VD 2026-10!");
    return;
  }

  // Tính ngày đầu và ngày cuối của tháng
  const [y, mo] = m.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  const start = m + "-01";
  const end = m + "-" + String(lastDay).padStart(2, "0");

  try {
    notify("Đang tải dữ liệu tháng " + m + "...", "info");
    
    const qMonth = query(
      collection(db, "violations"),
      where("coso", "==", COSO),
      where("ngay", ">=", start),
      where("ngay", "<=", end),
      orderBy("ngay")
    );
    
    const snap = await getDocs(qMonth);
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    if (items.length === 0) {
      notify("Tháng " + m + " chưa có vi phạm nào để xuất.");
      return;
    }

    notify("Đang chuẩn bị file Excel với " + items.length + " bản ghi...", "info");
    
    const XLSX = await loadXlsx();

    // ⭐ Tạo rows Excel với số liệu chính xác
    const rows = makeExcelRows(items);
    const columns = Object.keys(rows[0]);
    const aoa = [
      [ "Cơ sở: " + COSO ],
      [ "Tháng: " + m ],
      [ "Tổng số vi phạm: " + items.length ],
      []
    ];
    aoa.push(columns);
    rows.forEach(r => aoa.push(columns.map(c => r[c])));

    const ws = coerceNumericCells(XLSX.utils.aoa_to_sheet(aoa));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vi phạm tháng " + mo);
    
    const fileName = "vi_pham_" + COSO.replace(" ", "_") + "_thang_" + m + ".xlsx";
    XLSX.writeFile(wb, fileName);
    
    notify("✅ Đã xuất " + items.length + " bản ghi tháng " + m + "!", "success");
  } catch (e) {
    console.error(e);
    notify("Xuất Excel tháng thất bại: " + (e.message || e), "error");
  }
};

/* ===== XÓA TOÀN BỘ 1 THÁNG (chỉ Admin) ===== */
document.getElementById("btnDeleteMonth").onclick = async () => {
  if (!canDeleteMonth) {
    notify("Chỉ admin được xóa toàn bộ dữ liệu một tháng.");
    return;
  }
  const m = document.getElementById("filterMonth").value;
  if (!m) {
    notify("Chọn tháng cần xóa (ô bên cạnh), VD 2026-10!");
    return;
  }

  // Tính ngày đầu và ngày cuối của tháng
  const [y, mo] = m.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  const start = m + "-01";
  const end = m + "-" + String(lastDay).padStart(2, "0");

  try {
    // Trước khi xóa: đếm để xác nhận rõ ràng
    const qCount = query(
      collection(db, "violations"),
      where("coso", "==", COSO),
      where("ngay", ">=", start),
      where("ngay", "<=", end)
    );
    const snap = await getDocs(qCount);
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    if (items.length === 0) {
      notify("Tháng " + m + " chưa có vi phạm nào để xóa.");
      return;
    }

    // ⭐ CẢNH BÁO: Hãy xuất Excel trước khi xóa
    if (!(await ask(
      "⚠️ CẢNH BÁO QUAN TRỌNG:\n\n" +
      "Bạn có chắc đã XUẤT EXCEL tháng " + m + " chưa?\n\n" +
      "Sau khi xóa, dữ liệu chỉ lưu trong violationsTrash (không xuất được Excel nữa).\n\n" +
      "👉 Nếu chưa xuất, hãy bấm [Hủy] và bấm nút [Xuất Excel tháng] trước!",
      { title: "Đã xuất Excel chưa?", okText: "Đã xuất rồi, xóa đi", danger: true }
    ))) return;

    // Xác nhận lần 2
    if (!(await ask(
      "Xóa TOÀN BỘ " + items.length + " vi phạm tháng " + m + "?\n\n" +
      "Dữ liệu sẽ được sao lưu vào violationsTrash và ghi auditLogs.",
      { title: "Xóa cả tháng", okText: "Xóa tất cả", danger: true }
    ))) return;

    const btn = document.getElementById("btnDeleteMonth");
    btn.disabled = true;
    try {
      // Mỗi bản ghi = 2 thao tác (trash + xóa) + 1 audit/lô.
      const BATCH = 150;
      let done = 0;
      for (let i = 0; i < items.length; i += BATCH) {
        const chunk = items.slice(i, i + BATCH);
        const batch = writeBatch(db);
        chunk.forEach(item => {
          batch.set(
            doc(db, "violationsTrash", item.id),
            trashPayload(item, "month")
          );
          batch.delete(doc(db, "violations", item.id));
        });
        batch.set(doc(collection(db, "auditLogs")), {
          action: "deleteMonthViolations",
          actorUid: (auth.currentUser && auth.currentUser.uid) || profile.id || "",
          actorEmail: (auth.currentUser && auth.currentUser.email) || profile.email || "",
          coso: COSO,
          month: m,
          count: chunk.length,
          total: items.length,
          batch: Math.floor(i / BATCH) + 1,
          at: serverTimestamp()
        });
        await batch.commit();
        done += chunk.length;
      }
      notify("Đã xóa " + done + " vi phạm tháng " + m + " (đã sao lưu).");
      document.getElementById("filterMonth").value = "";

      // Làm mới lại phần đang hiển thị
      pendingDeletedIds.clear();
      if (isFiltering) {
        document.getElementById("btnClear").click();
      } else {
        // onSnapshot tự làm mới allData; chỉ cần render lại
        renderTable(getCurrentDisplayData());
      }
    } finally {
      btn.disabled = false;
    }
  } catch (e) {
    console.error(e);
    notify(
      "Lỗi xóa tháng.\nNếu Firebase yêu cầu tạo index, mở link trong Console (F12).\n" +
      (e.message || e)
    );
  }
};

/* ===== XUẤT EXCEL — nút hiện khi đang lọc 1 ngày ===== */

function updateExportButton() {
  const btn = document.getElementById("btnExport");
  const btnSang = document.getElementById("btnExportSang");
  const btnChieu = document.getElementById("btnExportChieu");
  // Chỉ hiện khi đang lọc 1 ngày và có dữ liệu
  const shown = isFiltering && filteredCache && filteredCache.length > 0;
  if (btn) btn.style.display = shown ? "inline-flex" : "none";
  if (btnSang) btnSang.style.display = shown ? "inline-flex" : "none";
  if (btnChieu) btnChieu.style.display = shown ? "inline-flex" : "none";
  updateActionMenu();
}

/* ===== XUẤT EXCEL (chỉ ngày đã lọc, không cần Admin) ===== */

// Chuẩn hóa "buổi" nhập vào: Sáng/Chiều (có dấu hay không) → SANG / CHIEU
function normBuoi(b) {
  return String(b || "")
    .toUpperCase()
    .replace(/[ÁÀẢÃẠ]/g, "A")
    .replace(/[ỀẾỂỄỆ]/g, "E")
    .trim();
}
function buoiLabel(b) {
  return normBuoi(b) === "CHIEU" ? "Chiều" : "Sáng";
}

// Đóng gói 1 danh sách bản ghi thành các dòng Excel (cùng cột như bảng)
function makeExcelRows(list) {
  return list.map((v, i) => ({
    STT: i + 1,
    "Mã SV": v.maSV || "",
    "Họ tên": v.hoTen || "",
    "Lớp": v.lop || "",
    "Khóa": v.khoaHoc || "",
    "Khoa": v.khoa || "",
    "Ngày": v.ngay || "",
    "Buổi": buoiLabel(v.buoi),
    "Vi phạm": v.vipham || "",
    "Thời gian nhập": (v.createdAt && v.createdAt.toDate
      ? v.createdAt.toDate().toLocaleString("vi-VN")
      : ""),
    "Người nhập": v.nguoiNhap || ""
  }));
}

// Excel: đổi ô "chữ số" thành số thật để dùng được SUM / công thức
function coerceNumericCells(ws) {
  Object.keys(ws).forEach(addr => {
    if (addr.charAt(0) === "!") return;
    const cell = ws[addr];
    if (!cell || cell.t !== "s" || typeof cell.v !== "string") return;
    const s = cell.v.trim();
    if (/^-?\d{1,9}(\.\d+)?$/.test(s)) {
      cell.t = "n";
      cell.v = Number(s);
      delete cell.w;
    }
  });
  return ws;
}

async function exportExcel(list, emptyMsg, fileNameSuffix) {
  if (!list.length) {
    notify(emptyMsg || "Không có dữ liệu để xuất!", "warn");
    return;
  }

  try {
    notify("Đang chuẩn bị file Excel…", "info");
    const XLSX = await loadXlsx();

    const rows = makeExcelRows(list);
    const columns = Object.keys(rows[0]);
    const aoa = [[ "Cơ sở: " + COSO ], []];
    aoa.push(columns);
    rows.forEach(r => aoa.push(columns.map(c => r[c])));

    const ws = coerceNumericCells(XLSX.utils.aoa_to_sheet(aoa));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vi phạm");
    const fileName = "vi_pham_" + COSO.replace(" ", "_") + "_" + currentFilterDate + (fileNameSuffix || "") + ".xlsx";
    XLSX.writeFile(wb, fileName);
    notify("Đã xuất " + list.length + " bản ghi.", "success");
  } catch (e) {
    notify("Xuất Excel thất bại: " + (e.message || e), "error");
  }
}

/* Xuất tất cả các bản ghi đã lọc (tôn trọng cả bộ lọc ngày/lớp/loại) */
document.getElementById("btnExport").onclick = () => {
  if (!isFiltering || !filteredCache) {
    notify("Hãy lọc theo 1 ngày trước khi xuất Excel!");
    return;
  }
  exportExcel(applyExtraFilters(filteredCache), "Ngày này không có dữ liệu để xuất!", "");
};

/* Xuất chỉ các bản ghi BUỔI SÁNG đã lọc */
document.getElementById("btnExportSang").onclick = () => {
  if (!isFiltering || !filteredCache) {
    notify("Hãy lọc theo 1 ngày trước khi xuất Excel!");
    return;
  }
  const sangOnly = applyExtraFilters(filteredCache).filter(v => normBuoi(v.buoi) === "SANG");
  exportExcel(sangOnly, "Ngày này không có vi phạm buổi sáng!", "_sang");
};

/* Xuất chỉ các bản ghi BUỔI CHIỀU đã lọc */
document.getElementById("btnExportChieu").onclick = () => {
  if (!isFiltering || !filteredCache) {
    notify("Hãy lọc theo 1 ngày trước khi xuất Excel!");
    return;
  }
  const chieuOnly = applyExtraFilters(filteredCache).filter(v => normBuoi(v.buoi) === "CHIEU");
  exportExcel(chieuOnly, "Ngày này không có vi phạm buổi chiều!", "_chieu");
};