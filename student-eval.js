/* =========================================================
   ĐÁNH GIÁ SINH VIÊN — mở từ nút dấu hỏi trên trang nhập
   - Bước 1: chọn cơ sở + tìm tên / mã SV.
   - Bước 2: tổng quan điểm, radar lỗi, lỗi khác, vi phạm gần đây.
   ========================================================= */

import { db, FIREBASE_CAMPUS } from "./firebase.js";
import {
  collection,
  getDocs,
  query,
  where,
  limit,
  startAfter
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
import { searchStudents, getStudentTree, getStudentsByClass } from "./student-data.js";
import {
  CAMPUS_NAMES,
  normalizeCampus,
  setActiveCampus
} from "./firebase-projects.js";

/* ================= CẤU HÌNH ĐÁNH GIÁ ================= */
const STANDARD_TYPES = [
  { key: "Đi trễ", chartLabel: ["Đi trễ"], aliases: ["di tre", "tre"] },
  { key: "Hút thuốc", chartLabel: ["Hút thuốc"], aliases: ["hut thuoc"] },
  { key: "Mang dép", chartLabel: ["Mang dép"], aliases: ["mang dep", "dep"] },
  { key: "Sai đồng phục", chartLabel: ["Sai", "đồng phục"], aliases: ["sai dong phuc", "dong phuc"] },
  { key: "Không thẻ sinh viên", chartLabel: ["Không thẻ", "sinh viên"], aliases: ["khong the sinh vien", "khong the sv", "the sinh vien"] },
  { key: "Vắng có phép", chartLabel: ["Vắng có phép"], aliases: ["vang co phep", "vang cp"] },
  { key: "Vắng không phép", chartLabel: ["Vắng không", "phép"], aliases: ["vang khong phep", "vang kp"] },
  { key: "Vắng chào cờ", chartLabel: ["Vắng chào cờ"], aliases: ["vang chao co", "chao co"] }
];

const RATING_LEVELS = [
  {
    key: "good",
    label: "Tốt",
    color: "#16a34a",
    desc: "Không ghi nhận vi phạm. Tiếp tục phát huy nếp học tập tốt."
  },
  {
    key: "fair",
    label: "Khá",
    color: "#ea580c",
    desc: "Có ít vi phạm. Cần tiếp tục duy trì và hạn chế lặp lại."
  },
  {
    key: "average",
    label: "Trung bình",
    color: "#ca8a04",
    desc: "Có dấu hiệu vi phạm lặp lại. Cần được nhắc nhở thường xuyên."
  },
  {
    key: "poor",
    label: "Kém",
    color: "#dc2626",
    desc: "Số lượt vi phạm cao. Cần gặp cố vấn học tập để có biện pháp hỗ trợ."
  }
];

const CACHE_MS = 5 * 60 * 1000;
const PAGE_SIZE = 500;
const MAX_PAGES = 6;
const MAX_RECENT = 8;

const SCHOOL_YEAR_START_MONTH = 9; // Năm học bắt đầu từ tháng 9
const SEARCH_LIMIT = 15;
const SEARCH_LIMIT_KHOA = 40;
const SEARCH_LIMIT_FALLBACK = 30;
const SEARCH_RESULT_CAP = 20;

/* ================= TIỆN ÍCH ================= */
function foldText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const STANDARD_BY_FOLD = new Map();
STANDARD_TYPES.forEach((type) => {
  STANDARD_BY_FOLD.set(foldText(type.key), type.key);
  (type.aliases || []).forEach((alias) => {
    STANDARD_BY_FOLD.set(foldText(alias), type.key);
  });
});

function splitViolations(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function matchStandardType(token) {
  return STANDARD_BY_FOLD.get(foldText(token)) || "";
}

function initials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "SV";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!m) return String(value || "—");
  return m[3] + "/" + m[2] + "/" + m[1];
}

function buoiLabel(value) {
  return String(value || "").toLowerCase().includes("chieu") ? "Chiều" : "Sáng";
}

function getRating(total) {
  if (total <= 0) return RATING_LEVELS[0];
  if (total <= 2) return RATING_LEVELS[1];
  if (total <= 5) return RATING_LEVELS[2];
  return RATING_LEVELS[3];
}

function getActiveCampus() {
  // Dùng đúng cơ sở của Firebase project đang kết nối (db trong firebase.js).
  return normalizeCampus(FIREBASE_CAMPUS);
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = String(text);
  return el;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs || {}).forEach(([key, value]) => {
    el.setAttribute(key, value);
  });
  return el;
}

function compareRecordsDesc(a, b) {
  const dateA = String(a.ngay || "");
  const dateB = String(b.ngay || "");
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const secA = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
  const secB = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
  return secB - secA;
}

/* ================= BỘ LỌC PHỤ ================= */
function pad2(value) {
  return String(value).padStart(2, "0");
}

// Năm học tính từ tháng 9: tháng 9–12 thuộc năm bắt đầu, tháng 1–8 thuộc năm kế tiếp.
function getSchoolYearStart(now = new Date()) {
  const month = now.getMonth() + 1;
  return month >= SCHOOL_YEAR_START_MONTH ? now.getFullYear() : now.getFullYear() - 1;
}

function buildPeriodOptions(now = new Date()) {
  const sy = getSchoolYearStart(now);
  const next = sy + 1;
  const options = [
    {
      value: "year",
      label: "Cả năm học " + sy + "–" + next,
      start: sy + "-09-01",
      end: next + "-08-31"
    },
    {
      value: "hk1",
      label: "Học kỳ 1 (T9–T12/" + sy + ")",
      start: sy + "-09-01",
      end: sy + "-12-31"
    },
    {
      value: "hk2",
      label: "Học kỳ 2 (T1–T5/" + next + ")",
      start: next + "-01-01",
      end: next + "-05-31"
    }
  ];

  // Đủ 12 tháng của năm học hiện tại: T9/năm bắt đầu → T8/năm kế tiếp.
  for (let i = 0; i < 12; i++) {
    const month = ((8 + i) % 12) + 1;
    const year = sy + Math.floor((8 + i) / 12);
    const mm = pad2(month);
    const lastDay = new Date(year, month, 0).getDate();
    options.push({
      value: "m:" + year + "-" + mm,
      label: "Tháng " + month + "/" + year,
      start: year + "-" + mm + "-01",
      end: year + "-" + mm + "-" + pad2(lastDay)
    });
  }

  return options;
}

function getSelectedPeriod() {
  const value = els.period ? els.period.value : "year";
  return periodOptions.find((item) => item.value === value) || periodOptions[0] || {
    value: "year",
    label: "Cả năm học",
    start: "0000-01-01",
    end: "9999-12-31"
  };
}

function recordDate(record) {
  return String((record && (record.ngay || record.dateKey)) || "").trim();
}

function isRecordInPeriod(record, period) {
  const date = recordDate(record);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return date >= period.start && date <= period.end;
}

function sameText(a, b) {
  return foldText(a) === foldText(b);
}

function getCampusKhoaList() {
  try {
    if (window.APP_CONFIG && typeof window.APP_CONFIG.khoaOf === "function") {
      return (window.APP_CONFIG.khoaOf(currentCampus) || []).filter(Boolean);
    }
  } catch (e) {}
  return [];
}

function getSelectedScope() {
  if (!els.scope) return { type: "all" };
  const index = Number(els.scope.value);
  return scopeOptions[index] || scopeOptions[0] || { type: "all" };
}

function scopeLabel(scope) {
  if (!scope || scope.type === "all") return "Tất cả khoa / lớp";
  if (scope.type === "khoa") return "Khoa " + scope.khoa;
  return "Lớp " + scope.lop + (scope.khoaHoc ? " · " + scope.khoaHoc : "");
}

function matchScope(student) {
  const scope = getSelectedScope();
  if (!scope || scope.type === "all") return true;
  if (scope.type === "khoa") return sameText(student.khoa, scope.khoa);
  if (scope.type === "lop") {
    if (!sameText(student.lop, scope.lop)) return false;
    if (student.khoa && scope.khoa && !sameText(student.khoa, scope.khoa)) return false;
    if (student.khoaHoc && scope.khoaHoc && !sameText(student.khoaHoc, scope.khoaHoc)) return false;
    return true;
  }
  return true;
}

function foldSearch(value) {
  return foldText(value).replace(/[^a-z0-9]+/g, " ").trim();
}

function sortStudentsByName(list, keyword) {
  const folded = foldSearch(keyword);
  return list.slice().sort((a, b) => {
    const aExact = foldSearch(a.tenSV) === folded ? 0 : 1;
    const bExact = foldSearch(b.tenSV) === folded ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return String(a.tenSV || "").localeCompare(String(b.tenSV || ""), "vi");
  });
}

/* ================= STATE ================= */
let modal = null;
let els = {};
let currentCampus = "";
let currentStudent = null;
let currentData = null;
let searchTimer = 0;
let searchSeq = 0;
let evalSeq = 0;
let lastFocus = null;
let isOpen = false;
let periodOptions = [];
let scopeOptions = [{ type: "all" }];
let scopeTreeToken = 0;
const evalCache = new Map();

/* ================= KHUNG MODAL ================= */
function buildModal() {
  if (modal) return;

  modal = document.createElement("div");
  modal.id = "studentEvalModal";
  modal.className = "seval-modal hidden";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "sevalTitle");
  modal.innerHTML = `
    <div class="seval-backdrop" data-seval-close></div>
    <div class="seval-shell">
      <header class="seval-head">
        <div class="seval-head-text">
          <span class="seval-eyebrow">Đánh giá sinh viên</span>
          <h2 id="sevalTitle">Tổng quan vi phạm</h2>
        </div>
        <button type="button" class="seval-close" data-seval-close aria-label="Đóng bảng đánh giá">
          ${window.appIcon ? window.appIcon("xmark") : "✕"}
        </button>
      </header>

      <div class="seval-main">
        <section id="sevalSearchView" class="seval-search">
          <p class="seval-intro">
            Tra cứu điểm rèn luyện và mức độ vi phạm của sinh viên dựa trên
            dữ liệu đã ghi trên hệ thống.
          </p>

          <div class="seval-controls">
            <label class="seval-field">
              <span>Cơ sở dữ liệu</span>
              <select id="sevalCampus" class="seval-select"></select>
            </label>

            <label class="seval-field seval-field-search">
              <span>Tìm sinh viên</span>
              <div class="seval-search-box">
                <span class="seval-search-icon" aria-hidden="true">
                  ${window.appIcon ? window.appIcon("magnifying-glass") : "🔍"}
                </span>
                <input
                  id="sevalSearch"
                  class="seval-input"
                  type="search"
                  placeholder="Nhập tên hoặc mã sinh viên..."
                  autocomplete="off"
                  spellcheck="false"
                >
              </div>
            </label>
          </div>

          <div class="seval-filters" role="group" aria-label="Bộ lọc phụ">
            <label class="seval-field">
              <span>Năm học / Học kỳ</span>
              <select id="sevalPeriod" class="seval-select"></select>
            </label>
            <label class="seval-field">
              <span>Khoa / Lớp</span>
              <select id="sevalScope" class="seval-select"></select>
            </label>
          </div>

          <div id="sevalCampusNote" class="seval-campus-note hidden"></div>
          <div id="sevalSearchHint" class="seval-hint">
            Nhập ít nhất 2 ký tự để tìm sinh viên.
          </div>
          <div id="sevalResults" class="seval-results" aria-live="polite"></div>
        </section>

        <section id="sevalDetailView" class="seval-detail hidden">
          <div class="seval-detail-top">
            <button type="button" id="sevalBack" class="seval-back-btn">
              ${window.appIcon ? window.appIcon("arrow-left") : "←"} Chọn sinh viên khác
            </button>
            <button type="button" id="sevalReload" class="seval-reload-btn">
              ${window.appIcon ? window.appIcon("rotate") : "↻"} Tải lại
            </button>
          </div>
          <div id="sevalDetailBody"></div>
        </section>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  els = {
    shell: modal.querySelector(".seval-shell"),
    searchView: modal.querySelector("#sevalSearchView"),
    detailView: modal.querySelector("#sevalDetailView"),
    campus: modal.querySelector("#sevalCampus"),
    period: modal.querySelector("#sevalPeriod"),
    scope: modal.querySelector("#sevalScope"),
    search: modal.querySelector("#sevalSearch"),
    searchHint: modal.querySelector("#sevalSearchHint"),
    results: modal.querySelector("#sevalResults"),
    campusNote: modal.querySelector("#sevalCampusNote"),
    back: modal.querySelector("#sevalBack"),
    reload: modal.querySelector("#sevalReload"),
    detailBody: modal.querySelector("#sevalDetailBody")
  };

  CAMPUS_NAMES.forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    els.campus.appendChild(option);
  });

  modal.addEventListener("click", (event) => {
    if (event.target.closest("[data-seval-close]")) {
      closeStudentEval();
      return;
    }
    if (!event.target.closest(".seval-radar-point")) {
      modal.querySelectorAll(".seval-tooltip").forEach((tip) => {
        tip.classList.add("hidden");
      });
    }
  });

  els.campus.addEventListener("change", onCampusChange);
  els.search.addEventListener("input", onSearchInput);
  els.period.addEventListener("change", onPeriodChange);
  els.scope.addEventListener("change", onScopeChange);
  els.back.addEventListener("click", () => {
    evalSeq++;
    currentStudent = null;
    currentData = null;
    showSearchView();
    els.search.focus();
  });
  els.reload.addEventListener("click", () => {
    if (currentStudent) loadEvaluation(currentStudent, { force: true });
  });
}

/* ================= MỞ / ĐÓNG ================= */
export function openStudentEval() {
  buildModal();

  lastFocus = document.activeElement;
  isOpen = true;
  currentCampus = getActiveCampus();
  currentStudent = null;
  currentData = null;
  evalSeq++;
  searchSeq++;
  window.clearTimeout(searchTimer);

  els.campus.value = currentCampus;
  populatePeriodOptions();
  populateScopeOptions();
  els.search.value = "";
  els.results.textContent = "";
  els.campusNote.classList.add("hidden");
  showSearchView();
  updateCampusUI();

  modal.classList.remove("hidden");
  document.body.classList.add("seval-open");
  document.body.style.overflow = "hidden";
  document.addEventListener("keydown", onModalKeydown);

  window.setTimeout(() => {
    if (!els.search.disabled) els.search.focus();
  }, 40);
}

export function closeStudentEval() {
  if (!modal || !isOpen) return;
  isOpen = false;
  modal.classList.add("hidden");
  document.body.classList.remove("seval-open");
  document.body.style.overflow = "";
  document.removeEventListener("keydown", onModalKeydown);

  if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === "function") {
    lastFocus.focus();
  }
}

function onModalKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    closeStudentEval();
    return;
  }

  if (event.key !== "Tab" || !modal) return;
  const focusables = [...modal.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]'
  )].filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (focusables.length === 0) return;

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/* ================= BỘ LỌC PHỤ: NĂM HỌC / KỲ + KHOA / LỚP ================= */
function populatePeriodOptions() {
  if (!els.period) return;
  periodOptions = buildPeriodOptions();
  els.period.textContent = "";

  const termGroup = document.createElement("optgroup");
  termGroup.label = "Năm học / Học kỳ";
  const monthGroup = document.createElement("optgroup");
  monthGroup.label = "Lọc theo từng tháng";

  periodOptions.forEach((period) => {
    const option = document.createElement("option");
    option.value = period.value;
    option.textContent = period.label;
    (period.value.startsWith("m:") ? monthGroup : termGroup).appendChild(option);
  });

  els.period.append(termGroup, monthGroup);
  els.period.value = "year";
}

function populateScopeOptions() {
  if (!els.scope) return;
  scopeTreeToken++;
  scopeOptions = [{ type: "all" }];
  els.scope.textContent = "";

  const all = document.createElement("option");
  all.value = "0";
  all.textContent = "Tất cả khoa / lớp";
  els.scope.appendChild(all);

  const khoaList = getCampusKhoaList();
  if (khoaList.length) {
    const group = document.createElement("optgroup");
    group.label = "Lọc theo khoa";
    khoaList.forEach((khoa) => {
      const index = scopeOptions.push({ type: "khoa", khoa }) - 1;
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = khoa;
      group.appendChild(option);
    });
    els.scope.appendChild(group);
  }

  els.scope.value = "0";
  loadClassScopeOptions(khoaList, scopeTreeToken);
}

async function loadClassScopeOptions(khoaList, token) {
  let tree = null;
  try {
    tree = await getStudentTree({ buildIfMissing: false });
  } catch (error) {
    // Không có cây lớp (hoặc chưa tải được) → vẫn lọc được theo khoa.
    console.warn("Không tải được danh sách lớp cho bộ lọc:", error);
    return;
  }
  if (token !== scopeTreeToken || !tree || !els.scope) return;

  // Cây lớp thuộc đúng dự án Firebase của cơ sở hiện tại; ưu tiên thứ tự khoa trong APP_CONFIG.
  const order = new Map(khoaList.map((khoa, index) => [foldText(khoa), index]));
  const khoaKeys = Object.keys(tree).sort((a, b) => {
    const ai = order.has(foldText(a)) ? order.get(foldText(a)) : Number.MAX_SAFE_INTEGER;
    const bi = order.has(foldText(b)) ? order.get(foldText(b)) : Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.localeCompare(b, "vi");
  });

  khoaKeys.forEach((khoa) => {
    const group = document.createElement("optgroup");
    group.label = "Lớp — " + khoa;
    const khoaHocKeys = Object.keys(tree[khoa] || {}).sort((a, b) => a.localeCompare(b, "vi"));

    khoaHocKeys.forEach((khoaHoc) => {
      const lops = Object.keys(tree[khoa][khoaHoc] || {}).sort((a, b) => a.localeCompare(b, "vi"));
      lops.forEach((lop) => {
        const index = scopeOptions.push({ type: "lop", khoa, khoaHoc, lop }) - 1;
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = "Lớp " + lop + " · " + khoaHoc;
        group.appendChild(option);
      });
    });

    if (group.children.length) els.scope.appendChild(group);
  });
}

function onPeriodChange() {
  // Phạm vi thời gian chỉ áp dụng khi phân tích vi phạm, không đổi kết quả tìm kiếm.
  if (els.searchHint && !els.searchHint.classList.contains("hidden")) {
    updateSearchHint();
  }
}

function onScopeChange() {
  if (els.search.disabled) return;
  const keyword = els.search.value.trim();
  if (keyword.length >= 2) onSearchInput();
}

/* ================= CHỌN CƠ SỞ ================= */
function updateCampusUI() {
  const selected = normalizeCampus(els.campus.value);
  const same = selected === currentCampus;

  els.campusNote.textContent = "";
  els.campusNote.classList.toggle("hidden", same);

  if (same) {
    els.search.disabled = false;
    els.period.disabled = false;
    els.scope.disabled = false;
    updateSearchHint();
    return;
  }

  els.search.disabled = true;
  els.period.disabled = true;
  els.scope.disabled = true;
  els.searchHint.classList.add("hidden");
  els.results.textContent = "";
  showSearchView();

  const title = createEl("strong", "seval-campus-note-title");
  title.textContent = "Cơ sở " + selected + " dùng dữ liệu riêng.";

  const desc = createEl("p", "seval-campus-note-desc");
  desc.textContent =
    "Bạn đang đăng nhập cơ sở " + currentCampus +
    ". Để tra cứu cơ sở " + selected +
    ", cần đăng nhập bằng tài khoản thuộc cơ sở đó.";

  const btn = createEl("button", "seval-switch-btn");
  btn.type = "button";
  btn.textContent = "Chuyển sang cơ sở " + selected;
  btn.addEventListener("click", () => {
    setActiveCampus(selected);
    clearCampusScopedCache();
    closeStudentEval();
    window.location.href = "login.html";
  });

  els.campusNote.append(title, desc, btn);
}

// Xoá dữ liệu tạm của cơ sở cũ trước khi sang cơ sở khác (giống auth.js).
function clearCampusScopedCache() {
  try {
    ["vp_profile", "coso", "role", "vp_email", "vp_uid", "vp_last_date", "vp_last_buoi"]
      .forEach((key) => localStorage.removeItem(key));
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith("vp_student_") || key.startsWith("vp_day_")) {
        localStorage.removeItem(key);
      }
    });
  } catch (e) {}
}

function onCampusChange() {
  updateCampusUI();
}

function updateSearchHint() {
  if (!els.searchHint || els.search.disabled) return;
  const period = getSelectedPeriod();
  els.searchHint.classList.remove("hidden");
  els.searchHint.textContent =
    "Đang dùng dữ liệu cơ sở " + currentCampus + " · " + period.label +
    ". Nhập ít nhất 2 ký tự để tìm sinh viên.";
}

/* ================= TÌM KIẾM ================= */
function onSearchInput() {
  if (els.search.disabled) return;
  window.clearTimeout(searchTimer);

  const keyword = els.search.value.trim();
  if (keyword.length < 2) {
    searchSeq++;
    els.results.textContent = "";
    updateSearchHint();
    return;
  }

  els.searchHint.classList.add("hidden");
  els.results.textContent = "";
  els.results.appendChild(createEl("div", "seval-loading", "Đang tìm sinh viên..."));

  const seq = ++searchSeq;
  searchTimer = window.setTimeout(() => runSearch(keyword, seq), 380);
}

async function searchByClass(keyword, scope) {
  let classList = null;
  try {
    classList = await getStudentsByClass(scope.khoa, scope.khoaHoc, scope.lop);
  } catch (error) {
    // Không đọc được danh sách lớp → tìm toàn cơ sở rồi lọc lại theo lớp.
    console.warn("Không tải được danh sách lớp, tìm toàn cơ sở rồi lọc:", error);
    const fallback = await searchStudents(keyword, SEARCH_LIMIT_FALLBACK, currentCampus);
    return sortStudentsByName(fallback.filter(matchScope), keyword);
  }

  const tokens = foldSearch(keyword).split(" ").filter(Boolean);
  const matched = classList.filter((sv) => {
    const haystack = foldSearch([sv.tenSV, sv.maSV, sv.lop, sv.khoaHoc, sv.khoa].join(" "));
    return tokens.every((token) => haystack.includes(token));
  });
  return sortStudentsByName(matched, keyword);
}

async function runSearch(keyword, seq) {
  try {
    const scope = getSelectedScope();
    let list;

    if (scope.type === "lop") {
      // Lọc theo lớp: đọc đúng danh sách lớp (một truy vấn) rồi tìm theo từ khóa.
      list = await searchByClass(keyword, scope);
    } else {
      const maxResults = scope.type === "khoa" ? SEARCH_LIMIT_KHOA : SEARCH_LIMIT;
      list = await searchStudents(keyword, maxResults, currentCampus);
      if (scope.type === "khoa") {
        list = list.filter((sv) => sameText(sv.khoa, scope.khoa));
      }
    }

    if (seq !== searchSeq) return;
    renderSearchResults(list, keyword, { scoped: scope.type !== "all", scope });
  } catch (error) {
    if (seq !== searchSeq) return;
    console.error("Lỗi tìm sinh viên:", error);
    els.results.textContent = "";
    const box = createEl("div", "seval-error");
    box.textContent =
      "Không tìm được sinh viên. Kiểm tra mạng rồi thử lại. " +
      ((error && (error.message || error.code)) || "");
    els.results.appendChild(box);
  }
}

function renderSearchResults(list, keyword, context = {}) {
  els.results.textContent = "";
  const scoped = !!context.scoped;
  const scope = context.scope || { type: "all" };

  if (!list.length) {
    const empty = createEl("div", "seval-empty");
    const icon = createEl("div", "seval-empty-icon");
    icon.innerHTML = window.appIcon ? window.appIcon("user-slash") : "🔎";

    if (scoped) {
      empty.append(
        icon,
        createEl("strong", "", "Không có kết quả trong phạm vi lọc"),
        createEl(
          "p",
          "",
          'Không tìm thấy sinh viên khớp "' + keyword + '" trong ' + scopeLabel(scope) + "."
        )
      );
      const clear = createEl("button", "seval-retry-btn", "Bỏ lọc Khoa / Lớp");
      clear.type = "button";
      clear.addEventListener("click", () => {
        els.scope.value = "0";
        onSearchInput();
      });
      empty.appendChild(clear);
    } else {
      empty.append(
        icon,
        createEl("strong", "", "Không tìm thấy sinh viên"),
        createEl("p", "", 'Không có kết quả cho "' + keyword + '". Thử tên khác hoặc mã SV.')
      );
    }

    els.results.appendChild(empty);
    return;
  }

  const title = createEl(
    "div",
    "seval-result-heading",
    "Chọn sinh viên để xem đánh giá" + (scoped ? " · " + scopeLabel(scope) : "")
  );
  els.results.appendChild(title);

  list.slice(0, SEARCH_RESULT_CAP).forEach((sv) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seval-result";
    btn.setAttribute(
      "aria-label",
      "Xem đánh giá " + (sv.tenSV || "sinh viên") + ", mã " + (sv.maSV || "")
    );

    const avatar = createEl("span", "seval-result-avatar", initials(sv.tenSV));
    const info = createEl("span", "seval-result-info");
    const name = createEl("span", "seval-result-name", sv.tenSV || "Chưa có tên");
    const meta = createEl("span", "seval-result-meta");
    meta.textContent = [sv.maSV, sv.lop, sv.khoaHoc, sv.khoa]
      .filter(Boolean)
      .join(" · ");

    info.append(name, meta);

    const arrow = createEl("span", "seval-result-arrow");
    arrow.innerHTML = window.appIcon ? window.appIcon("chevron-right") : "›";

    btn.append(avatar, info, arrow);
    btn.addEventListener("click", () => loadEvaluation(sv));
    els.results.appendChild(btn);
  });

  if (list.length > SEARCH_RESULT_CAP) {
    els.results.appendChild(
      createEl(
        "div",
        "seval-hint",
        "Hiển thị " + SEARCH_RESULT_CAP + "/" + list.length + " kết quả. Gõ thêm để thu hẹp."
      )
    );
  }
}

/* ================= TẢI DỮ LIỆU VI PHẠM ================= */
async function fetchViolations(maSV) {
  const all = [];
  let last = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const constraints = [
      where("coso", "==", currentCampus),
      where("maSV", "==", maSV),
      limit(PAGE_SIZE)
    ];
    if (last) constraints.push(startAfter(last));

    const snap = await getDocs(query(collection(db, "violations"), ...constraints));
    snap.forEach((docSnap) => {
      all.push({ id: docSnap.id, ...docSnap.data() });
    });

    if (snap.size < PAGE_SIZE) break;
    last = snap.docs[snap.docs.length - 1];
  }

  return all;
}

async function loadEvaluation(student, options = {}) {
  const seq = ++evalSeq;
  const period = getSelectedPeriod();
  currentStudent = student;
  showDetailView();

  els.detailBody.textContent = "";
  els.detailBody.appendChild(
    createEl("div", "seval-loading", "Đang tải dữ liệu vi phạm...")
  );

  const cacheKey = currentCampus + "|" + String(student.maSV || "");
  const cached = evalCache.get(cacheKey);
  if (!options.force && cached && Date.now() - cached.at < CACHE_MS) {
    const data = analyze(student, cached.records, period);
    currentData = data;
    renderDetail(data);
    return;
  }

  try {
    const records = await fetchViolations(student.maSV);
    if (seq !== evalSeq) return;
    evalCache.set(cacheKey, { at: Date.now(), records });
    const data = analyze(student, records, period);
    currentData = data;
    renderDetail(data);
  } catch (error) {
    if (seq !== evalSeq) return;
    console.error("Lỗi tải đánh giá sinh viên:", error);
    els.detailBody.textContent = "";

    const box = createEl("div", "seval-error");
    box.appendChild(createEl("strong", "", "Không tải được dữ liệu vi phạm"));

    const msg = createEl("p");
    if (error && error.code === "permission-denied") {
      msg.textContent =
        "Tài khoản hiện tại không có quyền đọc dữ liệu cơ sở " +
        currentCampus + ". Hãy kiểm tra lại cơ sở / quyền truy cập.";
    } else if (error && error.code === "failed-precondition") {
      msg.textContent =
        "Firestore cần tạo chỉ mục cho truy vấn này. Mở Console (F12) để lấy liên kết tạo index rồi thử lại.";
    } else {
      msg.textContent =
        "Kiểm tra kết nối mạng rồi thử lại. " +
        ((error && (error.message || error.code)) || "");
    }
    box.appendChild(msg);

    const retry = createEl("button", "seval-retry-btn", "Thử lại");
    retry.type = "button";
    retry.addEventListener("click", () => loadEvaluation(student, { force: true }));
    box.appendChild(retry);

    els.detailBody.appendChild(box);
  }
}

/* ================= PHÂN TÍCH ================= */
function analyze(student, records, period) {
  const activePeriod = period || getSelectedPeriod();
  const inPeriod = (records || []).filter((record) => isRecordInPeriod(record, activePeriod));
  const counts = new Map(STANDARD_TYPES.map((type) => [type.key, 0]));
  const otherMap = new Map();
  let total = 0;

  const parsed = inPeriod.map((record) => {
    const tokens = splitViolations(record.vipham);
    tokens.forEach((token) => {
      total++;
      const standard = matchStandardType(token);
      if (standard) {
        counts.set(standard, (counts.get(standard) || 0) + 1);
        return;
      }

      const fold = foldText(token);
      if (!fold) return;
      if (!otherMap.has(fold)) {
        otherMap.set(fold, { label: token, count: 0 });
      }
      otherMap.get(fold).count++;
    });
    return record;
  });

  const otherList = [...otherMap.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.label.localeCompare(b.label, "vi");
  });

  const otherTotal = otherList.reduce((sum, item) => sum + item.count, 0);
  const score = Math.max(0, 100 - total * 10);
  const rating = getRating(total);
  const sortedRecords = parsed.slice().sort(compareRecordsDesc);

  return {
    student,
    campus: currentCampus,
    period: activePeriod,
    records: sortedRecords,
    counts: Object.fromEntries(counts),
    otherList,
    otherTotal,
    total,
    score,
    rating,
    lastDate: sortedRecords[0] ? sortedRecords[0].ngay : ""
  };
}

/* ================= HIỂN THỊ CHI TIẾT ================= */
function showSearchView() {
  if (!els.searchView) return;
  els.searchView.classList.remove("hidden");
  els.detailView.classList.add("hidden");
  const main = modal && modal.querySelector(".seval-main");
  if (main) main.scrollTop = 0;
}

function showDetailView() {
  els.searchView.classList.add("hidden");
  els.detailView.classList.remove("hidden");
  els.detailView.scrollTop = 0;
  const main = modal.querySelector(".seval-main");
  if (main) main.scrollTop = 0;
}

function renderDetail(data) {
  const body = els.detailBody;
  body.textContent = "";
  body.style.setProperty("--seval-rating", data.rating.color);

  body.appendChild(renderHero(data));
  body.appendChild(renderStats(data));
  body.appendChild(renderRatingBanner(data));

  const grid = createEl("div", "seval-grid");
  grid.appendChild(renderRadarCard(data));
  grid.appendChild(renderOtherCard(data));
  body.appendChild(grid);

  body.appendChild(renderRecentCard(data));

  const note = createEl("p", "seval-footnote");
  note.textContent =
    "Cách tính: mỗi lượt vi phạm trừ 10 điểm (tối thiểu 0). " +
    "Mức đánh giá: 0 lượt – Tốt (xanh); 1–2 lượt – Khá (cam); " +
    "3–5 lượt – Trung bình (vàng); từ 6 lượt – Kém (đỏ). " +
    "Số liệu chỉ gồm vi phạm đã gửi lên hệ thống trong phạm vi " +
    data.period.label + ".";
  body.appendChild(note);
}

function renderHero(data) {
  const hero = createEl("div", "seval-hero");
  hero.style.setProperty("--seval-rating", data.rating.color);

  const avatar = createEl("div", "seval-avatar", initials(data.student.tenSV));

  const identity = createEl("div", "seval-identity");
  identity.appendChild(createEl("h3", "seval-name", data.student.tenSV || "Chưa có tên"));
  identity.appendChild(
    createEl("p", "seval-id", "Mã SV: " + (data.student.maSV || "—"))
  );

  const chips = createEl("div", "seval-chips");
  [
    ["Lớp", data.student.lop],
    ["Khóa", data.student.khoaHoc],
    ["Khoa", data.student.khoa],
    ["Kỳ", data.period.label],
    ["Cơ sở", data.campus]
  ].forEach(([label, value]) => {
    if (!value) return;
    chips.appendChild(createEl("span", "seval-chip", label + ": " + value));
  });
  identity.appendChild(chips);

  const score = createEl("div", "seval-score");
  score.appendChild(createEl("span", "seval-score-label", "Điểm đánh giá"));
  const scoreLine = createEl("div", "seval-score-line");
  scoreLine.appendChild(createEl("span", "seval-score-num", data.score));
  scoreLine.appendChild(createEl("span", "seval-score-max", "/100"));
  score.appendChild(scoreLine);
  score.appendChild(createEl("span", "seval-rating-badge", data.rating.label));

  hero.append(avatar, identity, score);
  return hero;
}

function renderStats(data) {
  const stats = createEl("div", "seval-stats");
  const items = [
    ["Tổng lượt vi phạm", data.total],
    ["Số lần ghi nhận", data.records.length],
    ["Lỗi khác", data.otherTotal],
    ["Gần nhất", data.lastDate ? formatDate(data.lastDate) : "—"]
  ];

  items.forEach(([label, value]) => {
    const card = createEl("div", "seval-stat");
    card.appendChild(createEl("span", "seval-stat-label", label));
    card.appendChild(createEl("strong", "seval-stat-value", value));
    stats.appendChild(card);
  });

  return stats;
}

function renderRatingBanner(data) {
  const banner = createEl("div", "seval-rating-banner");
  banner.style.setProperty("--seval-rating", data.rating.color);

  const text = createEl("div", "seval-rating-text");
  text.appendChild(createEl("strong", "", "Đánh giá: " + data.rating.label));
  text.appendChild(createEl("p", "", data.rating.desc));
  banner.appendChild(text);

  const ranges = ["0 lượt", "1–2 lượt", "3–5 lượt", "6+ lượt"];
  const scale = createEl("div", "seval-scale");
  scale.setAttribute("role", "list");
  scale.setAttribute("aria-label", "Thang đánh giá từ tốt đến kém");

  RATING_LEVELS.forEach((level, index) => {
    const active = level.key === data.rating.key;
    const item = createEl(
      "div",
      "seval-scale-item" + (active ? " is-active" : "")
    );
    item.style.setProperty("--seval-level", level.color);
    item.setAttribute("role", "listitem");
    if (active) item.setAttribute("aria-current", "true");

    item.appendChild(createEl("span", "seval-scale-dot"));
    item.appendChild(createEl("span", "seval-scale-name", level.label));
    item.appendChild(createEl("span", "seval-scale-range", ranges[index]));
    scale.appendChild(item);
  });

  banner.appendChild(scale);
  return banner;
}

function renderRadarCard(data) {
  const card = createEl("div", "seval-card seval-radar-card");

  const head = createEl("div", "seval-card-head");
  const headText = createEl("div");
  headText.appendChild(createEl("h4", "", "Biểu đồ lỗi vi phạm"));
  headText.appendChild(
    createEl("p", "", "Đưa chuột hoặc chạm vào điểm để xem số lần phạm lỗi.")
  );
  head.appendChild(headText);
  card.appendChild(head);

  const wrap = createEl("div", "seval-radar-wrap");
  const svg = svgEl("svg", {
    viewBox: "0 0 560 440",
    class: "seval-radar",
    role: "img",
    "aria-label": "Biểu đồ radar các loại vi phạm của " + (data.student.tenSV || "sinh viên")
  });
  const tooltip = createEl("div", "seval-tooltip hidden");
  tooltip.setAttribute("role", "status");
  tooltip.setAttribute("aria-live", "polite");
  wrap.append(svg, tooltip);
  card.appendChild(wrap);

  renderRadar(svg, data.counts, data.rating, tooltip, wrap);
  card.appendChild(renderLegend(data));

  return card;
}

function renderLegend(data) {
  const legend = createEl("div", "seval-legend");
  const max = Math.max(1, ...STANDARD_TYPES.map((type) => data.counts[type.key] || 0));

  STANDARD_TYPES.forEach((type) => {
    const count = data.counts[type.key] || 0;
    const item = createEl("div", "seval-legend-item");
    item.style.setProperty("--seval-rating", data.rating.color);
    item.style.setProperty("--seval-pct", Math.round((count / max) * 100) + "%");

    item.appendChild(createEl("span", "seval-legend-dot"));
    item.appendChild(createEl("span", "seval-legend-name", type.key));
    item.appendChild(createEl("span", "seval-legend-count", count));

    const bar = createEl("span", "seval-legend-bar");
    bar.appendChild(createEl("span"));
    item.appendChild(bar);

    legend.appendChild(item);
  });

  const other = createEl("div", "seval-legend-item is-other");
  other.style.setProperty("--seval-rating", "#64748b");
  other.style.setProperty(
    "--seval-pct",
    Math.round((data.otherTotal / Math.max(1, max, data.otherTotal)) * 100) + "%"
  );
  other.appendChild(createEl("span", "seval-legend-dot"));
  other.appendChild(createEl("span", "seval-legend-name", "Khác (xem riêng)"));
  other.appendChild(createEl("span", "seval-legend-count", data.otherTotal));
  const otherBar = createEl("span", "seval-legend-bar");
  otherBar.appendChild(createEl("span"));
  other.appendChild(otherBar);
  legend.appendChild(other);

  return legend;
}

function renderRadar(svg, counts, rating, tooltip, wrap) {
  svg.textContent = "";

  const W = 560;
  const H = 440;
  const cx = W / 2;
  const cy = H / 2 + 4;
  const R = 136;
  const LABEL_R = R + 34;
  const RINGS = 4;
  const angles = STANDARD_TYPES.map((_, index) => -Math.PI / 2 + (index * Math.PI * 2) / STANDARD_TYPES.length);

  const maxValue = Math.max(0, ...STANDARD_TYPES.map((type) => counts[type.key] || 0));
  const niceMax = Math.max(RINGS, Math.ceil(maxValue / RINGS) * RINGS);

  const point = (radius, angle) => ({
    x: cx + Math.cos(angle) * radius,
    y: cy + Math.sin(angle) * radius
  });

  const gridGroup = svgEl("g", { class: "seval-radar-grid-group" });
  for (let ring = 1; ring <= RINGS; ring++) {
    const radius = (R * ring) / RINGS;
    const points = angles.map((angle) => {
      const p = point(radius, angle);
      return p.x.toFixed(2) + "," + p.y.toFixed(2);
    }).join(" ");
    gridGroup.appendChild(svgEl("polygon", { points, class: "seval-radar-grid" }));
  }
  angles.forEach((angle) => {
    const p = point(R, angle);
    gridGroup.appendChild(svgEl("line", {
      x1: cx,
      y1: cy,
      x2: p.x.toFixed(2),
      y2: p.y.toFixed(2),
      class: "seval-radar-spoke"
    }));
  });
  svg.appendChild(gridGroup);

  for (let ring = 1; ring <= RINGS; ring++) {
    const value = Math.round((niceMax * ring) / RINGS);
    const y = cy - (R * ring) / RINGS;
    const label = svgEl("text", {
      x: cx + 7,
      y: (y - 3).toFixed(2),
      class: "seval-radar-scale"
    });
    label.textContent = value;
    svg.appendChild(label);
  }

  const dataPoints = STANDARD_TYPES.map((type, index) => {
    const value = counts[type.key] || 0;
    const radius = value > 0 ? (R * value) / niceMax : 0;
    return { type, value, ...point(radius, angles[index]) };
  });

  const area = svgEl("polygon", {
    points: dataPoints.map((p) => p.x.toFixed(2) + "," + p.y.toFixed(2)).join(" "),
    class: "seval-radar-area"
  });
  area.style.fill = rating.color;
  area.style.stroke = rating.color;
  svg.appendChild(area);

  dataPoints.forEach((p) => {
    const group = svgEl("g", {
      class: "seval-radar-point",
      tabindex: "0",
      role: "button",
      "aria-label": p.type.key + ": " + p.value + " lần"
    });

    const halo = svgEl("circle", {
      cx: p.x.toFixed(2),
      cy: p.y.toFixed(2),
      r: 10,
      class: "seval-radar-halo"
    });
    halo.style.stroke = rating.color;

    const hit = svgEl("circle", {
      cx: p.x.toFixed(2),
      cy: p.y.toFixed(2),
      r: 16,
      class: "seval-radar-hit"
    });

    const dot = svgEl("circle", {
      cx: p.x.toFixed(2),
      cy: p.y.toFixed(2),
      r: 5.5,
      class: "seval-radar-dot"
    });
    dot.style.fill = rating.color;

    group.append(halo, hit, dot);

    const show = () => showRadarTooltip(tooltip, wrap, dot, p.type.key, p.value);
    const hide = () => tooltip.classList.add("hidden");

    group.addEventListener("mouseenter", show);
    group.addEventListener("focus", show);
    group.addEventListener("click", show);
    group.addEventListener("mouseleave", hide);
    group.addEventListener("blur", hide);
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        show();
      }
    });

    svg.appendChild(group);
  });

  STANDARD_TYPES.forEach((type, index) => {
    const angle = angles[index];
    const p = point(LABEL_R, angle);
    const cos = Math.cos(angle);
    const anchor = cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle";
    const lines = type.chartLabel || [type.key];

    const text = svgEl("text", {
      x: p.x.toFixed(2),
      y: p.y.toFixed(2),
      class: "seval-radar-label",
      "text-anchor": anchor,
      "dominant-baseline": "middle"
    });

    lines.forEach((line, lineIndex) => {
      const tspan = svgEl("tspan", {
        x: p.x.toFixed(2),
        dy: lineIndex === 0 ? (lines.length > 1 ? "-0.45em" : "0") : "1.15em"
      });
      tspan.textContent = line;
      text.appendChild(tspan);
    });

    svg.appendChild(text);
  });
}

function showRadarTooltip(tooltip, wrap, dot, label, count) {
  const dotRect = dot.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  if (!wrapRect.width) return;

  tooltip.textContent = "";
  tooltip.appendChild(createEl("strong", "", label));
  tooltip.appendChild(createEl("span", "", count + " lần"));
  tooltip.classList.remove("hidden");

  const x = dotRect.left - wrapRect.left + dotRect.width / 2;
  const y = dotRect.top - wrapRect.top;
  const width = tooltip.offsetWidth;
  const clampedX = Math.min(
    Math.max(x, width / 2 + 6),
    Math.max(width / 2 + 6, wrapRect.width - width / 2 - 6)
  );

  tooltip.classList.toggle("is-below", y < 62);
  tooltip.style.left = clampedX + "px";
  tooltip.style.top = (y < 62 ? dotRect.bottom - wrapRect.top : y) + "px";
}

function renderOtherCard(data) {
  const card = createEl("div", "seval-card seval-other-card");
  card.style.setProperty("--seval-rating", data.rating.color);

  const head = createEl("div", "seval-card-head");
  const headText = createEl("div");
  headText.appendChild(createEl("h4", "", "Lỗi khác"));
  headText.appendChild(
    createEl("p", "", "Các lỗi không nằm trong 8 nhóm chuẩn được ghi riêng tại đây.")
  );
  head.appendChild(headText);
  head.appendChild(createEl("span", "seval-count-badge", data.otherTotal));
  card.appendChild(head);

  if (!data.otherList.length) {
    const empty = createEl("div", "seval-other-empty");
    const icon = createEl("span", "seval-other-empty-icon");
    icon.innerHTML = window.appIcon ? window.appIcon("circle-check") : "✓";
    empty.append(icon, createEl("p", "", "Không có lỗi khác trong phạm vi đã chọn."));
    card.appendChild(empty);
    return card;
  }

  const list = createEl("ul", "seval-other-list");
  data.otherList.forEach((item) => {
    const li = createEl("li", "seval-other-item");
    li.appendChild(createEl("span", "seval-other-name", item.label));
    li.appendChild(createEl("span", "seval-other-count", item.count + " lần"));
    list.appendChild(li);
  });
  card.appendChild(list);
  return card;
}

function renderRecentCard(data) {
  const card = createEl("div", "seval-card seval-recent-card");

  const head = createEl("div", "seval-card-head");
  const headText = createEl("div");
  headText.appendChild(createEl("h4", "", "Vi phạm gần đây"));
  headText.appendChild(
    createEl("p", "", "Các bản ghi mới nhất trong phạm vi đã chọn.")
  );
  head.appendChild(headText);
  head.appendChild(createEl("span", "seval-count-badge", data.records.length));
  card.appendChild(head);

  if (!data.records.length) {
    const empty = createEl("div", "seval-other-empty");
    const icon = createEl("span", "seval-other-empty-icon is-good");
    icon.innerHTML = window.appIcon ? window.appIcon("circle-check") : "✓";
    empty.append(icon, createEl("p", "", "Không có vi phạm trong phạm vi đã chọn."));
    card.appendChild(empty);
    return card;
  }

  const list = createEl("div", "seval-recent-list");
  data.records.slice(0, MAX_RECENT).forEach((record) => {
    const item = createEl("div", "seval-recent-item");

    const line = createEl("div", "seval-recent-line");
    line.appendChild(
      createEl("span", "seval-recent-date", formatDate(record.ngay))
    );
    line.appendChild(
      createEl("span", "seval-recent-buoi", "Buổi " + buoiLabel(record.buoi))
    );
    item.appendChild(line);

    const chips = createEl("div", "seval-recent-chips");
    splitViolations(record.vipham).forEach((token) => {
      const isStandard = !!matchStandardType(token);
      chips.appendChild(
        createEl(
          "span",
          "seval-recent-chip" + (isStandard ? "" : " is-other"),
          token
        )
      );
    });
    item.appendChild(chips);
    list.appendChild(item);
  });

  card.appendChild(list);
  return card;
}
