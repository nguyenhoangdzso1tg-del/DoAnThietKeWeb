/* =========================================================
   TRANG NHẬP VI PHẠM — logic chính (đã tách khỏi index.html)
   ========================================================= */
import { sendViolations, hasSentViolation } from "./sendfirebase.js";
import { openRanking } from "./index-ranking.js";

// ================= CƠ SỞ =================
// Đọc từ config.js để không phải sửa nhiều nơi khi thêm khoa.
const APP_CFG = window.APP_CONFIG || {};
const COSO_CVA = APP_CFG.COSO_CVA || "Chu Văn An";
const COSO_MC = APP_CFG.COSO_MC || "Mạc Cửu";
function favKhoa(coso) {
  return APP_CFG.khoaOf
    ? APP_CFG.khoaOf(coso)
    : (coso === COSO_MC
      ? ["CƠ KHÍ - XÂY DỰNG", "ĐIỆN - ĐIỆN TỬ", "DU LỊCH - NGOẠI NGỮ"]
      : ["KINH TẾ - NÔNG NGHIỆP", "CÔNG NGHỆ THÔNG TIN"]);
}
function getCoso() {
  return localStorage.getItem("coso") || COSO_CVA;
}

// ================= STATE =================
let data = {};
let currentLevel = "khoa";
let navStack = [];              // tránh trùng window.history
let selected = {};
let violationList = [];
let isSending = false;

function updateStatus() {
  document.getElementById("status").innerText =
    `Khoa: ${selected.khoa || "—"} | ` +
    `Khóa: ${selected.khoaHoc || "—"} | ` +
    `Lớp: ${selected.lop || "—"}`;
}

/* Dữ liệu chưa gửi lưu riêng theo uid → đăng xuất không mất */
function violationKey() {
  const uid = localStorage.getItem("vp_uid") || "guest";
  return "violationList_" + uid;
}
function notify(message, type) {
  if (typeof window.uiToast === "function") window.uiToast(message, type);
  else console.log("[thông báo]", message);
}
async function ask(message, options) {
  if (typeof window.uiConfirm === "function") {
    return window.uiConfirm(message, options);
  }
  return Promise.resolve(window.confirm(message));
}

// ================= BẢNG VI PHẠM =================
function renderViolationTable() {
  const table = document.getElementById("violationTable");
  if (!table) return;
  table.innerHTML = "";

  violationList.forEach((v, index) => {
    const tr = document.createElement("tr");
    tr.className = "border-t";

    [
      v["Mã SV"], v["Họ tên"], v["Lớp"], v["Khóa"],
      v["Khoa"], v["Ngày"], buoiLabel(v["Buổi"]), v["Vi phạm"]
    ].forEach((value) => {
      const td = document.createElement("td");
      td.className = "p-2";
      td.textContent = value == null ? "" : String(value);
      tr.appendChild(td);
    });

    const tdAction = document.createElement("td");
    tdAction.className = "p-2 text-center";
    const btn = document.createElement("button");
    btn.className = "bg-red-500 text-white px-2 py-1 rounded";
    btn.type = "button";
    btn.textContent = "X";
    btn.setAttribute("aria-label", "Xóa dòng vi phạm của " + (v["Họ tên"] || "sinh viên"));
    btn.onclick = () => deleteViolation(index);
    tdAction.appendChild(btn);
    tr.appendChild(tdAction);
    table.appendChild(tr);
  });

  updateSendCount();
}

async function deleteViolation(index) {
  const ok = await ask("Bạn có chắc muốn xóa dòng vi phạm này?", {
    title: "Xóa vi phạm", okText: "Xóa", danger: true
  });
  if (!ok) return;

  violationList.splice(index, 1);
  saveData();
  renderViolationTable();
  notify("Đã xóa dòng vi phạm.", "success");
}

function updateSendCount() {
  const label = document.getElementById("sendLabel");
  const btn = document.getElementById("sendBtn");
  if (!label) return;
  label.textContent = violationList.length
    ? "Gửi (" + violationList.length + ")"
    : "Gửi";
  if (btn) btn.setAttribute("aria-label", label.textContent);
}

function renderButtons(list, callback) {
  const content = document.getElementById("content");
  content.innerHTML = "";
  list.forEach(item => {
    const btn = document.createElement("button");
    btn.className = "bg-white p-4 rounded shadow hover:bg-blue-100";
    btn.innerText = item;
    btn.onclick = () => callback(item);
    content.appendChild(btn);
  });
}

function showKhoa() {
  selected.khoa = null;
  selected.khoaHoc = null;
  selected.lop = null;
  selected.sv = null;
  updateStatus();

  document.getElementById("title").innerText = "Chọn khoa";
  renderButtons(Object.keys(data), khoa => {
    navStack.push(showKhoa);
    selected.khoa = khoa;
    updateStatus();
    showKhoaHoc(khoa);
  });
}

function sortKhoaHocKeys(keys) {
  function rank(name) {
    const s = String(name)
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // bỏ dấu để bắt "CĐ" / "CD"
      .replace(/\s+/g, "");

    // CĐ9+K5 / CD9+K5 / CĐ9K5
    let m = s.match(/CD9\+?K(\d+)/) || s.match(/CĐ9\+?K(\d+)/);
    if (m) return 100 + Number(m[1]); // 105, 106, 107...

    // CĐ K18 / CDK18 / K18
    m = s.match(/CDK(\d+)/) || s.match(/[^A-Z]K(\d+)$/) || s.match(/^K(\d+)/);
    if (m) return 200 + Number(m[1]); // 218, 219, 220...

    // còn lại
    m = s.match(/K(\d+)/);
    if (m) return 300 + Number(m[1]);
    return 900;
  }

  return [...keys].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    return String(a).localeCompare(String(b), "vi");
  });
}

function showKhoaHoc(khoa) {
  selected.khoa = khoa;
  selected.khoaHoc = null;
  selected.lop = null;
  selected.sv = null;
  updateStatus();

  document.getElementById("title").innerText = "Chọn khóa";

  const raw = Object.keys(data[khoa] || {});
  const keys = sortKhoaHocKeys(raw);

  renderButtons(keys, khoaHoc => {
    navStack.push(() => showKhoaHoc(khoa));
    selected.khoaHoc = khoaHoc;
    updateStatus();
    showLop(khoa, khoaHoc);
  });
}

function showLop(khoa, khoaHoc) {
  selected.khoa = khoa;
  selected.khoaHoc = khoaHoc;
  selected.lop = null;
  selected.sv = null;
  updateStatus();

  document.getElementById("title").innerText = "Chọn lớp";
  renderButtons(Object.keys(data[khoa][khoaHoc]), lop => {
    navStack.push(() => showLop(khoa, khoaHoc));
    selected.lop = lop;
    updateStatus();
    showSinhVien(khoa, khoaHoc, lop);
  });
}

async function showSinhVien(khoa, khoaHoc, lop) {
  selected.khoa = khoa;
  selected.khoaHoc = khoaHoc;
  selected.lop = lop;
  selected.sv = null;
  updateStatus();
  document.getElementById("title").innerText = "Danh sách sinh viên";

  const content = document.getElementById("content");
  content.innerHTML = "";

  // Tạo input bằng DOM → không ghép tên khoa/lớp vào thuộc tính oninput.
  const searchWrap = document.createElement("div");
  searchWrap.className = "col-span-full mb-4 relative";
  const input = document.createElement("input");
  input.type = "text";
  input.id = "searchSV";
  input.placeholder = "🔍  Tìm sinh viên...";
  input.className = "w-full p-2 border rounded";
  input.addEventListener("input", () => autoCompleteSV(khoa, khoaHoc, lop));
  const suggest = document.createElement("div");
  suggest.id = "suggestBox";
  suggest.className = "absolute bg-white border w-full rounded shadow z-10 hidden";
  searchWrap.append(input, suggest);
  content.appendChild(searchWrap);

  const loading = document.createElement("div");
  loading.id = "classLoading";
  loading.className = "col-span-full text-gray-600 p-4";
  loading.textContent = "Đang tải danh sách lớp…";
  content.appendChild(loading);

  try {
    // Chỉ tải danh sách của đúng lớp đang mở (tiết kiệm lượt đọc Firestore).
    const { getStudentsByClass } = await import("./student-data.js");
    const list = await getStudentsByClass(khoa, khoaHoc, lop);
    data[khoa][khoaHoc][lop] = list;
    loading.remove();
    renderSinhVienList(list);
  } catch (e) {
    console.error(e);
    loading.remove();
    const note = document.createElement("div");
    note.className = "col-span-full text-red-500 p-4 bg-white rounded shadow";
    note.textContent = "Không tải được danh sách lớp. " + (e.message || "");
    content.appendChild(note);
  }
}
function renderSinhVienList(list) {
  const content = document.getElementById("content");
  content.querySelectorAll("button").forEach(b => b.remove());

  list.forEach(sv => {
    const btn = document.createElement("button");
    btn.className = "bg-white p-4 rounded shadow hover:bg-blue-100 text-left";

    const name = document.createElement("div");
    name.className = "font-semibold";
    name.textContent = sv.tenSV;
    const code = document.createElement("div");
    code.className = "text-xs text-gray-500";
    code.textContent = sv.maSV;
    btn.append(name, code);

    btn.onclick = () => {
      navStack.push(() => showSinhVien(selected.khoa, selected.khoaHoc, selected.lop));
      selected.sv = sv;
      showViPham();
    };

    content.appendChild(btn);
  });
}

const VIOLATION_OPTIONS = [
  "Đi trễ", "Hút thuốc", "Mang dép", "Sai đồng phục",
  "Không thẻ sinh viên", "Vắng có phép", "Vắng không phép", "Vắng chào cờ"
];

function todayString() {
  const d = new Date();
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}
function defaultBuoi() {
  const hour = new Date().getHours();
  return hour >= 12 ? "chieu" : "sang";
}
function normalizeBuoi(value) {
  const s = String(value || "").trim().toLowerCase();
  return s.includes("chiều") || s.includes("chieu") ? "chieu" : "sang";
}
function buoiLabel(value) {
  return normalizeBuoi(value) === "chieu" ? "Chiều" : "Sáng";
}
function isValidDateString(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}
function makePendingId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "vp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 12);
}
function getCurrentProfile() {
  return window.currentProfile || null;
}
function profileName() {
  return (getCurrentProfile() && getCurrentProfile().displayName) ||
    localStorage.getItem("nguoiNhap") || "";
}
function profileEmail() {
  return (getCurrentProfile() && getCurrentProfile().email) ||
    localStorage.getItem("vp_email") || "";
}
function profileCoso() {
  return (getCurrentProfile() && getCurrentProfile().coso) ||
    localStorage.getItem("coso") || "";
}
function buildChip(label, value, className, onChange) {
  const chip = document.createElement("label");
  chip.className = "vp-chip" + (className ? " " + className : "");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.value = value;
  if (className === "vipham") cb.className = "vipham";
  if (value === "Khác") cb.id = "viphamKhac";
  const text = document.createElement("span");
  text.textContent = label;
  cb.addEventListener("change", () => {
    chip.classList.toggle("selected", cb.checked);
    if (onChange) onChange();
  });
  chip.append(cb, text);
  return chip;
}

function showViPham() {
  const content = document.getElementById("content");
  document.getElementById("title").innerText = "Ghi nhận vi phạm";
  content.innerHTML = "";

  const card = document.createElement("div");
  card.className = "bg-white p-6 rounded shadow col-span-full";

  const svLine = document.createElement("p");
  const strong = document.createElement("b");
  strong.textContent = "Sinh viên:";
  svLine.append(strong, " " + (selected.sv.tenSV || "") + " (" + (selected.sv.maSV || "") + ")");
  card.appendChild(svLine);

  const chips = document.createElement("div");
  chips.className = "mt-4 flex flex-wrap gap-2";
  VIOLATION_OPTIONS.forEach((label) => chips.appendChild(buildChip(label, label, "vipham")));
  chips.appendChild(buildChip("Khác", "Khác", "", toggleOtherViolation));
  card.appendChild(chips);

  const otherInput = document.createElement("input");
  otherInput.type = "text";
  otherInput.id = "otherViolation";
  otherInput.maxLength = 200;
  otherInput.placeholder = "Nhiều lỗi thì cách nhau bằng dấu phẩy, ví dụ: nói chuyện, quậy";
  otherInput.className = "border p-2 mt-2 w-full";
  otherInput.style.display = "none";
  card.appendChild(otherInput);

  const controls = document.createElement("div");
  controls.className = "mt-4 flex flex-wrap items-center gap-2";

  const dateInput = document.createElement("input");
  dateInput.type = "date";
  dateInput.id = "date";
  dateInput.className = "border p-2";
  // Mặc định LUÔN là hôm nay; không lấy ngày của lần nhập trước.
  dateInput.value = todayString();

  const buoiSelect = document.createElement("select");
  buoiSelect.id = "buoi";
  buoiSelect.className = "border p-2";
  [["sang", "Sáng"], ["chieu", "Chiều"]].forEach(([value, label]) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    buoiSelect.appendChild(opt);
  });
  const savedBuoi = localStorage.getItem("vp_last_buoi");
  buoiSelect.value = savedBuoi ? normalizeBuoi(savedBuoi) : defaultBuoi();
  buoiSelect.addEventListener("change", () =>
    localStorage.setItem("vp_last_buoi", buoiSelect.value));

  controls.append(dateInput, buoiSelect);
  card.appendChild(controls);

  const dateWarn = document.createElement("div");
  dateWarn.id = "dateWarn";
  dateWarn.className = "text-sm mt-2 font-medium";
  dateWarn.style.display = "none";
  card.appendChild(dateWarn);

  function refreshDateWarn() {
    if (dateInput.value && dateInput.value !== todayString()) {
      dateWarn.textContent =
        "Lưu ý: bạn đang nhập cho ngày " + dateInput.value +
        ", không phải hôm nay (" + todayString() + ").";
      dateWarn.style.display = "block";
    } else {
      dateWarn.style.display = "none";
    }
  }
  dateInput.addEventListener("change", refreshDateWarn);
  refreshDateWarn();

  const actions = document.createElement("div");
  actions.className = "mt-4 flex flex-wrap gap-2";

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "bg-blue-600 text-white px-4 py-2 rounded";
  addBtn.textContent = "Thêm và chọn SV khác";
  addBtn.onclick = () => handleAddViolation(false);

  const addMoreBtn = document.createElement("button");
  addMoreBtn.type = "button";
  addMoreBtn.className = "bg-slate-200 text-slate-800 px-4 py-2 rounded";
  addMoreBtn.textContent = "Thêm và nhập tiếp";
  addMoreBtn.onclick = () => handleAddViolation(true);

  actions.append(addBtn, addMoreBtn);
  card.appendChild(actions);
  content.appendChild(card);
}

async function handleAddViolation(keepForm) {
  try {
    await addViolation(keepForm);
  } catch (e) {
    console.error("Không thêm được vi phạm:", e);
    notify(
      "Không thêm được vi phạm: " + (e && e.message ? e.message : e),
      "error"
    );
  }
}

function toggleOtherViolation() {
  const checkbox = document.getElementById("viphamKhac");
  const input = document.getElementById("otherViolation");
  if (!checkbox || !input) return;

  if (checkbox.checked) {
    input.style.display = "block";
    input.focus();
  } else {
    input.style.display = "none";
    input.value = "";
  }
}

// ================= ADD VIOLATION =================
async function addViolation(keepForm) {
  const date = document.getElementById("date").value;
  const buoi = normalizeBuoi(document.getElementById("buoi").value);

  if (!isValidDateString(date)) {
    notify("Vui lòng chọn ngày hợp lệ (YYYY-MM-DD)!", "error");
    return;
  }

  const violations = [];
  document.querySelectorAll(".vipham:checked").forEach((cb) => {
    violations.push(cb.value);
  });

  const otherCheckbox = document.getElementById("viphamKhac");
  const otherInput = document.getElementById("otherViolation");
  if (otherCheckbox.checked) {
    const otherViolations = otherInput.value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (otherViolations.length === 0) {
      notify("Vui lòng nhập lỗi vi phạm khác!", "error");
      otherInput.focus();
      return;
    }
    violations.push(...otherViolations);
  }

  if (violations.length === 0) {
    notify("Chưa chọn lỗi vi phạm!", "warn");
    return;
  }

  if (violations.join(", ").length > 480) {
    notify(
      "Nội dung lỗi quá dài (tối đa 480 ký tự). Hãy rút gọn.",
      "error"
    );
    return;
  }

  if (date !== todayString()) {
    const ok = await ask(
      "Bạn đang nhập vi phạm cho ngày " + date +
      ", không phải hôm nay (" + todayString() + ").\n" +
      "Tiếp tục thêm cho ngày đã chọn?",
      { title: "Ngày khác hôm nay", okText: "Tiếp tục", danger: true }
    );
    if (!ok) return;
  }

  const splitTypes = (s) => String(s || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const localTypes = new Set();
  violationList.forEach((v) => {
    if (
      v["Mã SV"] === selected.sv.maSV &&
      v["Ngày"] === date &&
      normalizeBuoi(v["Buổi"]) === buoi
    ) {
      splitTypes(v["Vi phạm"]).forEach((t) => localTypes.add(t));
    }
  });
  const duplicateTypes = violations.filter((t) =>
    localTypes.has(t.trim().toLowerCase()));
  const duplicateLocal = duplicateTypes.length > 0;

  let duplicateSent = false;
  if (!duplicateLocal) {
    try {
      duplicateSent = await hasSentViolation({
        coso: profileCoso(),
        ngay: date,
        maSV: selected.sv.maSV,
        buoi,
        violations // ⭐ Truyền danh sách vi phạm để kiểm tra trùng thông minh
      });
    } catch (e) {
      console.warn("Không kiểm tra được dữ liệu đã gửi:", e);
    }
  }

  if (duplicateLocal || duplicateSent) {
    const ok = await ask(
      "Sinh viên này đã có vi phạm TRÙNG LOẠI trong ngày " + date +
      " buổi " + buoiLabel(buoi) + " (" +
      (duplicateLocal ? duplicateTypes : violations).join(", ") + ").\n" +
      "Bạn có chắc muốn thêm dòng trùng không?",
      { title: "Có thể trùng lặp", okText: "Vẫn thêm", danger: true }
    );
    if (!ok) return;
  }

  violationList.push({
    id: makePendingId(),
    "Mã SV": selected.sv.maSV,
    "Họ tên": selected.sv.tenSV,
    "Lớp": selected.lop,
    "Khóa": selected.khoaHoc,
    "Khoa": selected.khoa,
    "Ngày": date,
    "Buổi": buoi,
    "Vi phạm": violations.join(", "),
    "Người nhập": profileName(),
    "Email người nhập": profileEmail(),
    "Coso": profileCoso()
  });

  localStorage.setItem("vp_last_buoi", buoi);
  saveData();
  renderViolationTable();
  notify("Đã thêm vào danh sách vi phạm.", "success");

  if (keepForm) {
    document.querySelectorAll(".vipham:checked, #viphamKhac").forEach((cb) => {
      cb.checked = false;
      cb.closest(".vp-chip")?.classList.remove("selected");
    });
    toggleOtherViolation();
  } else {
    navStack = [];
    showKhoa();
  }
}

// ================= GỬI LÊN FIREBASE (không phải xuất Excel) =================
async function guiViPham() {
  if (violationList.length === 0) {
    notify("Chưa có dữ liệu để gửi!", "warn");
    return;
  }
  if (isSending) return;

  const ok = await ask(
    "Gửi " + violationList.length + " dòng vi phạm lên hệ thống chung?",
    { title: "Gửi dữ liệu", okText: "Gửi" }
  );
  if (!ok) return;

  isSending = true;
  const label = document.getElementById("sendLabel");
  if (label) label.textContent = "Đang gửi…";

  try {
    await sendViolations(violationList);
    violationList = [];
    saveData();
    renderViolationTable();
    notify("Đã gửi thành công!", "success");
  } catch (e) {
    console.error(e);
    // sendViolations đã gỡ những bản gửi THÀNH CÔNG; phần còn lại giữ lại trên máy.
    saveData();
    renderViolationTable();
    notify("Gửi thất bại. Phần chưa gửi vẫn còn trên máy, không bị mất.", "error");
  } finally {
    isSending = false;
    updateSendCount();
  }
}

function goBack() {
  if (navStack.length > 0) {
    navStack.pop()();
  }
}
// KHI OUT RA VẪN CÒN DỮ LIỆU
function saveData() {
  localStorage.setItem(violationKey(), JSON.stringify(violationList));
  updateSendCount();
}

function loadData() {
  let raw = localStorage.getItem(violationKey());
  // Di chuyển dữ liệu từ key cũ (không theo uid) sang key mới.
  if (!raw && localStorage.getItem("violationList")) {
    raw = localStorage.getItem("violationList");
    localStorage.setItem(violationKey(), raw);
    localStorage.removeItem("violationList");
  }
  if (raw) {
    try {
      violationList = JSON.parse(raw) || [];
    } catch {
      violationList = [];
    }
  }

  if (!Array.isArray(violationList)) violationList = [];

  // Chuẩn hóa dữ liệu cũ đang chờ gửi (buổi, id, người nhập).
  let changed = false;
  violationList = violationList.map((v) => {
    const out = { ...v };
    if (!out.id) {
      out.id = makePendingId();
      changed = true;
    }
    const nb = normalizeBuoi(out["Buổi"]);
    if (out["Buổi"] !== nb) {
      out["Buổi"] = nb;
      changed = true;
    }
    if (!out["Người nhập"]) {
      out["Người nhập"] = profileName();
      changed = true;
    }
    if (!out["Email người nhập"]) {
      out["Email người nhập"] = profileEmail();
      changed = true;
    }
    if (!out["Coso"]) {
      out["Coso"] = profileCoso();
      changed = true;
    }
    return out;
  });
  if (changed) saveData();
  renderViolationTable();
}
//AUTOCOMPLETE
function autoCompleteSV(khoa, khoaHoc, lop) {
  const keyword = document.getElementById("searchSV").value;
  const box = document.getElementById("suggestBox");

  if (!keyword.trim()) {
    box.classList.add("hidden");
    return;
  }

  const list = data[khoa][khoaHoc][lop].filter(sv =>
    matchesSearch(sv, keyword, { khoa, khoaHoc, lop })
  );

  box.innerHTML = "";
  box.classList.remove("hidden");

  list.forEach(sv => {
    const div = document.createElement("div");
    div.className = "p-2 hover:bg-blue-100 cursor-pointer";

    const name = document.createElement("div");
    name.className = "font-medium";
    name.textContent = sv.tenSV;
    const code = document.createElement("div");
    code.className = "text-xs text-gray-500";
    code.textContent = sv.maSV;
    div.append(name, code);

    div.onclick = () => {
      document.getElementById("searchSV").value = `${sv.tenSV} (${sv.maSV})`;
      box.classList.add("hidden");

      navStack.push(() => showSinhVien(khoa, khoaHoc, lop));
      selected.sv = sv;
      showViPham();
    };

    box.appendChild(div);
  });
}
function openProfile() {
  window.location.href = "profile.html";
}

// ===== QUẢN LÍ SINH VIÊN — chỉ admin/quản lí thấy nút, không còn mật khẩu cứng =====
function openQuanlySV() {
  window.location.href = "quanly-sv.html";
}

// ===== MENU 3 GẠCH ☰ (điện thoại): mở/đóng 3 icon tròn =====
function setMenuIcon(name) {
  const icon = document.getElementById("menuIcon");
  if (!icon) return;
  icon.outerHTML = window.appIcon(name).replace(
    'class="icon ',
    'id="menuIcon" class="icon '
  );
}
function toggleMobileNav() {
  const open = document.body.classList.toggle("mobile-nav-open");
  setMenuIcon(open ? "xmark" : "bars");
  const menu = document.getElementById("menuBtn");
  if (menu) {
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "Đóng menu" : "Mở menu");
  }
}
function mobileNavOff() {
  document.body.classList.remove("mobile-nav-open");
  setMenuIcon("bars");
  const menu = document.getElementById("menuBtn");
  if (menu) {
    menu.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-label", "Mở menu");
  }
}

//==================================TÌM KIẾM==============================================
let globalSearchTimer = null;
function globalSearchSV() {
  clearTimeout(globalSearchTimer);
  globalSearchTimer = setTimeout(runGlobalSearch, 450);
}
function normText(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Khớp khi MỌI từ khóa đều có trong: tên / mã SV / lớp / khóa / khoa.
// Gõ "nguyễn hoàng k5", "Nguyễn Hoàng K5" hay "nguyen hoang k5" đều được.
function matchesSearch(sv, keyword, extra) {
  const tokens = normText(keyword).split(" ").filter(Boolean);
  if (tokens.length === 0) return false;
  const hay = normText(
    [sv.tenSV, sv.maSV, extra.lop, extra.khoaHoc, extra.khoa].join(" ")
  );
  return tokens.every(t => hay.includes(t));
}

function renderGlobalResults(matched, keyword) {
  const box = document.getElementById("globalResult");
  box.innerHTML = "";

  if (!matched.length) {
    const empty = document.createElement("div");
    empty.className = "p-2 text-gray-500";
    empty.textContent = "Không tìm thấy theo tên/mã SV.";
    box.appendChild(empty);

    // Tìm sâu: chỉ tải toàn bộ khi người dùng chủ động bấm (tránh tốn lượt đọc)
    const deepBtn = document.createElement("button");
    deepBtn.type = "button";
    deepBtn.className = "block w-full text-left p-2 text-blue-600 hover:bg-blue-50 text-sm";
    deepBtn.textContent = "Tìm trong toàn bộ danh sách (tốn nhiều lượt đọc)";
    deepBtn.onclick = async () => {
      if (!(await ask(
        "Tìm trong toàn bộ danh sách sẽ tải toàn bộ sinh viên về máy " +
        "(có thể tốn hàng nghìn lượt đọc Firestore). Chỉ nên dùng khi thật sự cần.\n\nTiếp tục?",
        { title: "Tìm sâu", okText: "Tiếp tục" }
      ))) return;

      deepBtn.disabled = true;
      deepBtn.textContent = "Đang tải toàn bộ…";
      try {
        const { loadAllStudents } = await import("./student-data.js");
        const all = await loadAllStudents();
        const allowKhoa = new Set(favKhoa(getCoso()));
        const found = all.filter(sv =>
          allowKhoa.has(sv.khoa) &&
          matchesSearch(sv, keyword, {
            khoa: sv.khoa,
            khoaHoc: sv.khoaHoc,
            lop: sv.lop
          })
        ).slice(0, 30);
        renderGlobalResults(found, keyword);
      } catch (e) {
        console.error(e);
        box.innerHTML = "";
        const err = document.createElement("div");
        err.className = "p-2 text-red-500";
        err.textContent = "Không tải được dữ liệu. Kiểm tra mạng rồi thử lại.";
        box.appendChild(err);
      }
    };
    box.appendChild(deepBtn);
    box.classList.remove("hidden");
    return;
  }

  matched.forEach(sv => {
    const div = document.createElement("div");
    div.className = "p-2 hover:bg-blue-100 cursor-pointer";

    const name = document.createElement("div");
    name.className = "font-medium";
    name.textContent = sv.tenSV;
    const meta = document.createElement("div");
    meta.className = "text-xs text-gray-500";
    meta.textContent = sv.maSV + " — " + sv.lop + " — " + sv.khoaHoc;
    div.append(name, meta);

    div.onclick = () => {
      box.classList.add("hidden");
      document.getElementById("globalSearch").value = "";

      // RESET HISTORY (rất quan trọng)
      navStack = [];

      // PUSH LẠI ĐẦY ĐỦ LUỒNG
      navStack.push(showKhoa);
      navStack.push(() => showKhoaHoc(sv.khoa));
      navStack.push(() => showLop(sv.khoa, sv.khoaHoc));
      navStack.push(() => showSinhVien(sv.khoa, sv.khoaHoc, sv.lop));

      // SET STATE
      selected.khoa = sv.khoa;
      selected.khoaHoc = sv.khoaHoc;
      selected.lop = sv.lop;
      selected.sv = { tenSV: sv.tenSV, maSV: sv.maSV };

      updateStatus();
      showViPham();
    };

    box.appendChild(div);
  });

  box.classList.remove("hidden");
}

async function runGlobalSearch() {
  const keyword = (document.getElementById("globalSearch")?.value || "").trim();
  const box = document.getElementById("globalResult");
  if (!box) return;

  if (!keyword) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }

  if (normText(keyword).length < 2) {
    box.innerHTML = `<div class="p-2 text-gray-500">Nhập ít nhất 2 ký tự để tìm.</div>`;
    box.classList.remove("hidden");
    return;
  }

  box.innerHTML = `<div class="p-2 text-gray-500">Đang tìm…</div>`;
  box.classList.remove("hidden");

  try {
    const { searchStudents } = await import("./student-data.js");
    const coso = getCoso(); // ⭐ Lấy cơ sở hiện tại
    const matched = await searchStudents(keyword, 20, coso);
    renderGlobalResults(matched, keyword);
  } catch (e) {
    console.error(e);
    box.innerHTML = `<div class="p-2 text-red-500">Không tìm được. Kiểm tra mạng rồi thử lại.</div>`;
  }
}

// START
export async function loadStudents() {
  try {
    const content = document.getElementById("content");
    if (content) content.innerHTML = '<div class="col-span-full text-gray-600 p-4">Đang tải cây khoa / khóa / lớp…</div>';

    const { getStudentTree } = await import("./student-data.js");
    const metaTree = await getStudentTree();

    // Chỉ giữ các khoa thuộc cơ sở đã chọn
    const allow = new Set(favKhoa(getCoso()));
    const allowedKeys = Object.keys(metaTree).filter(k => allow.has(k));
    const useKeys = allowedKeys.length ? allowedKeys : Object.keys(metaTree);

    // Cây chỉ chứa tên lớp + số lượng; danh sách SV sẽ tải khi mở lớp.
    const tree = {};
    useKeys.forEach(khoa => {
      tree[khoa] = {};
      Object.keys(metaTree[khoa] || {}).forEach(khoaHoc => {
        tree[khoa][khoaHoc] = {};
        Object.keys(metaTree[khoa][khoaHoc] || {}).forEach(lop => {
          tree[khoa][khoaHoc][lop] = [];
        });
      });
    });

    data = tree;

    // Dòng thông báo cơ sở đang dùng — chỉ ghi ngắn gọn
    const cosoLine = document.getElementById("cosoline");
    if (cosoLine) {
      cosoLine.innerText = "Cơ sở: " + getCoso();
    }

    showKhoa();
    loadData();
  } catch (e) {
    console.error(e);
    notify("Lỗi tải danh sách SV từ Firebase: " + (e.message || e), "error");
  }
}

// ================= GẮN SỰ KIỆN (thay cho onclick/oninput trong HTML) =================
function initIndexMain() {
  const on = (id, event, handler) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
  };

  on("backBtn", "click", goBack);
  on("sendBtn", "click", guiViPham);
  on("rankBtnSidebar", "click", openRanking);
  on("globalSearch", "input", globalSearchSV);
  on("menuBtn", "click", toggleMobileNav);
  on("doorBtn", "click", () => {
    mobileNavOff();
    openProfile();
  });
  on("svBtn", "click", () => {
    mobileNavOff();
    openQuanlySV();
  });
  on("cupBtn", "click", () => {
    mobileNavOff();
    openRanking();
  });
  on("helpBtn", "click", () => {
    mobileNavOff();
    import("./student-eval.js")
      .then((mod) => mod.openStudentEval())
      .catch((e) => {
        console.error("Không mở được bảng đánh giá sinh viên:", e);
        notify("Không mở được bảng đánh giá sinh viên.", "error");
      });
  });
}

initIndexMain();

// Giữ alias cho code cũ gọi exportExcel()
window.exportExcel = guiViPham;
