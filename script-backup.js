import { db } from "./firebase.js";
import { requireApproved, applyProfileUI } from "./app-auth.js";
import { loadXlsx } from "./excel.js";

import {
  collection,
  query,
  where,
  getDocs,
  limit,
  orderBy,
  startAfter
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

/* ===== XÁC THỰC & QUYỀN ===== */
const profile = await requireApproved({
  requireRole: ["admin", "manager"]
});
if (!profile) {
  // requireApproved đã chuyển trang hoặc hiện thông báo — dừng module tại đây
  await new Promise(() => {});
}
applyProfileUI(profile);

function notify(message, type) {
  if (typeof window.uiToast === "function") window.uiToast(message, type);
  else console.log("[thông báo]", message);
}

/* ===== CƠ SỞ (Chu Văn An / Mạc Cửu) ===== */
const CFG = window.APP_CONFIG || {};
const COSO_CVA = CFG.COSO_CVA || "Chu Văn An";
const COSO_MC = CFG.COSO_MC || "Mạc Cửu";
const COSO = profile.coso || localStorage.getItem("coso") || "";
if (!COSO) window.location.href = "login.html";

const cosoLineEl = document.getElementById("cosoLine");
if (cosoLineEl) cosoLineEl.textContent = "Cơ sở: " + COSO;

/* ===== CACHE DỮ LIỆU NGÀY CŨ (tránh đọc lại Firestore khi bấm qua lại) ===== */
const DAY_CACHE_PREFIX = "vp_day_v1_";
const DAY_CACHE_TTL = 10 * 60 * 1000; // 10 phút
const dateMemory = new Map();

function dayKey(d) {
  return (
    d.year + "-" +
    String(d.month).padStart(2, "0") + "-" +
    String(d.day).padStart(2, "0")
  );
}

function localDateKey(date) {
  return (
    date.getFullYear() + "-" +
    String(date.getMonth() + 1).padStart(2, "0") + "-" +
    String(date.getDate()).padStart(2, "0")
  );
}

function isRecentDate(dateStr) {
  const now = new Date();
  const todayStr = localDateKey(now);
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
  const cutoffStr = localDateKey(cutoff);
  return dateStr >= cutoffStr && dateStr <= todayStr;
}

function dayCacheKey(dateStr) {
  return DAY_CACHE_PREFIX + encodeURIComponent(COSO) + "_" + dateStr;
}

function readDayCache(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function writeDayCache(key, list, at = Date.now()) {
  try {
    localStorage.setItem(key, JSON.stringify({ at, list }));
  } catch {
    /* localStorage đầy: vẫn dùng cache trong RAM */
  }
}

function isFreshDay(entry) {
  return !!(entry && entry.at && Date.now() - entry.at < DAY_CACHE_TTL);
}

async function fetchViolationsForDate(d, { force = false } = {}) {
  const dateStr = dayKey(d);
  const memKey = COSO + "|" + dateStr;
  const isRecent = isRecentDate(dateStr);
  const key = dayCacheKey(dateStr);

  if (!force && !isRecent) {
    const memoryEntry = dateMemory.get(memKey);
    if (isFreshDay(memoryEntry) && Array.isArray(memoryEntry.list)) {
      return { list: memoryEntry.list, fromCache: true };
    }
    dateMemory.delete(memKey);

    const cached = readDayCache(key);
    if (isFreshDay(cached) && Array.isArray(cached.list)) {
      dateMemory.set(memKey, cached);
      return { list: cached.list, fromCache: true };
    }
  }

  const result = [];
  let lastDoc = null;

  while (true) {
    const constraints = [
      where("coso", "==", COSO),
      where("ngay", "==", dateStr),
      orderBy("ngay"),
      limit(1000)
    ];

    if (lastDoc) {
      constraints.push(startAfter(lastDoc));
    }

    const snap = await getDocs(
      query(collection(db, "violations"), ...constraints)
    );

    snap.forEach((doc) => {
      result.push({
        id: doc.id,
        ...doc.data()
      });
    });

    if (snap.size < 1000) break;

    lastDoc = snap.docs[snap.docs.length - 1];
  }

  const loadedAt = Date.now();
  const entry = { at: loadedAt, list: result };
  dateMemory.set(memKey, entry);
  writeDayCache(key, result, loadedAt);

  return { list: result, fromCache: false };
}

async function mapLimit(items, concurrency, fn) {
  const results = new Array(items.length);
  let index = 0;

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (true) {
        const i = index++;
        if (i >= items.length) return;
        results[i] = await fn(items[i], i);
      }
    }
  );

  await Promise.all(workers);
  return results;
}

async function getSelectedViolations({ force = false } = {}) {
  if (selectedDates.length === 0) {
    return { list: [], usedCache: false };
  }

  // Ngày gần luôn truy vấn mới; ngày cũ dùng cache còn hạn, trừ khi force.
  const results = await mapLimit(
    selectedDates,
    5,
    (d) => fetchViolationsForDate(d, { force })
  );

  return {
    list: results.flatMap((result) => result.list),
    usedCache: results.some((result) => result.fromCache)
  };
}

function updateDataLoadedAt(elementId, usedCache) {
  const element = document.getElementById(elementId);
  if (!element) return;

  const now = new Date();
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  element.textContent =
    "Dữ liệu tải lúc " + time +
    (usedCache ? " (có ngày dùng dữ liệu đã lưu)" : "");
}


// 2. Khởi tạo các biến cho lịch

let selectedDates = []; 
// mỗi phần tử: { day, month, year }

let today = new Date();
let currentMonth = today.getMonth();    // 0 = Tháng 1
let currentYear = today.getFullYear();

const monthYearLabel = document.getElementById('monthYear');
const calendarBody = document.getElementById('calendar-body');

const months = [
    "Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4",
    "Tháng 5", "Tháng 6", "Tháng 7", "Tháng 8",
    "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12"
];

// 3. Hàm hiển thị lịch cho tháng, năm cho trước
function renderCalendar(month, year) {
    calendarBody.innerHTML = '';
    // Xác định ngày đầu tiên của tháng (0=CN)
    let firstDay = new Date(year, month, 1).getDay();
    // Số ngày trong tháng đó
    let daysInMonth = new Date(year, month + 1, 0).getDate();

    let date = 1;
    // Tạo 6 hàng (đủ cho 5-6 tuần)
    for (let i = 0; i < 6; i++) {
        let row = document.createElement('tr');
        for (let j = 0; j < 7; j++) {
            let cell = document.createElement('td');
            if (i === 0 && j < firstDay) {
                // Các ô trước ngày 1
                cell.classList.add('inactive');
            } else if (date > daysInMonth) {
                // Các ô sau khi hết ngày tháng
                cell.classList.add('inactive');
            } else {
    // 1. Hiển thị số ngày (span riêng để chấm báo không lẫn vào chữ số)
    cell.textContent = "";
    const dayNum = document.createElement("span");
    dayNum.className = "day-num";
    dayNum.textContent = date;
    cell.appendChild(dayNum);

    // 2. Gắn dữ liệu ngày / tháng / năm vào ô
    cell.dataset.day = date;
    cell.dataset.month = month + 1;
    cell.dataset.year = year;

    // 3. GẮN CLICK CHO Ô NGÀY (BẠN ĐANG THIẾU DÒNG NÀY)
    cell.addEventListener("click", () => {
        handleDateClick(cell);
    });

    // 4. Tăng ngày
    date++;
}

            row.appendChild(cell);
        }
        calendarBody.appendChild(row);
    }
    monthYearLabel.innerText = months[month] + ' ' + year;
    refreshDayBadges();
}

/* Chấm số bản ghi đã tải được cho mỗi ngày (không gọi thêm Firestore). */
function refreshDayBadges() {
  document.querySelectorAll("#calendar-body td[data-day]").forEach(cell => {
    const old = cell.querySelector(".day-badge");
    if (old) old.remove();

    const dateStr = cell.dataset.year + "-" +
      String(cell.dataset.month).padStart(2, "0") + "-" +
      String(cell.dataset.day).padStart(2, "0");

    const cached = readDayCache(dayCacheKey(dateStr));
    const memoryEntry = dateMemory.get(COSO + "|" + dateStr);
    const list = (cached && Array.isArray(cached.list))
      ? cached.list
      : (memoryEntry && Array.isArray(memoryEntry.list) ? memoryEntry.list : []);
    const count = list.length;
    if (!count) return;

    const badge = document.createElement("span");
    badge.className = "day-badge";
    badge.textContent = count > 9 ? "9+" : String(count);
    badge.title = count + " bản ghi vi phạm";
    cell.appendChild(badge);
  });
}

const VIOLATION_TYPES = [
  "Đi trễ",
  "Hút thuốc",
  "Mang dép",
  "Sai đồng phục",
  "Không thẻ sinh viên",
  "Vắng có phép",
  "Vắng không phép",
  "Vắng chào cờ"
];



// 4. Xử lý nút chuyển tháng
document.getElementById('prevMonth').addEventListener('click', function() {
    currentMonth--;
    if (currentMonth < 0) {
        currentYear--;
        currentMonth = 11;
    }
    renderCalendar(currentMonth, currentYear);
});
document.getElementById('nextMonth').addEventListener('click', function() {
    currentMonth++;
    if (currentMonth > 11) {
        currentYear++;
        currentMonth = 0;
    }
    renderCalendar(currentMonth, currentYear);
});




// 7. Khởi tạo lịch khi vừa load trang
renderCalendar(currentMonth, currentYear);
function aggregateOne(v) {
  const result = {
    maSV: v.maSV,
    hoTen: v.hoTen,
    lop: v.lop,
    khoa: v.khoa,
    khoaHoc: v.khoaHoc,
    ngay: v.ngay
  };

  // mặc định = 0
  VIOLATION_TYPES.forEach(type => {
    result[type] = 0;
  });

  // các lỗi KHÁC (gõ tay, không thuộc 7 loại chuẩn)
  result.khac = [];

  // tách lỗi
  const list = String(v.vipham || "").split(",").map(x => x.trim()).filter(Boolean);

  list.forEach(l => {
    if (VIOLATION_TYPES.includes(l)) {
      result[l]++;
    } else {
      result.khac.push(l);
    }
  });

  result.tong = list.length;
  return result;
}
function groupViolations(data) {
  const map = {};

  data.forEach(v => {
    const key = v.maSV + "_" + v.ngay;

    if (!map[key]) {
      map[key] = aggregateOne(v);
    } else {
      const temp = aggregateOne(v);
      VIOLATION_TYPES.forEach(t => {
        map[key][t] += temp[t];
      });
      map[key].khac.push(...temp.khac);
      map[key].tong += temp.tong;
    }
  });

  return Object.values(map);
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* Gắn data-label từ <thead> để CSS biến mỗi dòng thành thẻ trên điện thoại.
   Cột lỗi = 0 vẫn giữ số "0" trong DOM để Excel cộng được, nhưng hiển thị "–". */
function decorateViolationRow(tr, tableId, firstViolationIndex) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const heads = Array.from(table.querySelectorAll("thead th")).map(th => th.textContent.trim());
  Array.from(tr.children).forEach((td, i) => {
    td.dataset.label = heads[i] || "";

    if (i >= firstViolationIndex && i <= firstViolationIndex + 8) {
      const n = Number(td.textContent.trim()) || 0;
      td.classList.add(n > 0 ? "viol-badge" : "viol-zero");
      td.textContent = "";
      const chip = document.createElement("span");
      chip.className = n > 0
        ? "u-chip " + (n >= 3 ? "bad" : "warn")
        : "u-chip viol-zero-chip";
      chip.textContent = String(n);
      chip.title = n > 0 ? (n + " lỗi") : "Không có lỗi";
      td.appendChild(chip);
      return;
    }

    if (!td.textContent.trim()) {
      td.classList.add("is-empty");
      return;
    }
    const span = document.createElement("span");
    span.className = "cell-value";
    while (td.firstChild) span.appendChild(td.firstChild);
    td.appendChild(span);
  });
}

// Cột "Chi tiết khác": tên các lỗi gõ tay (cột "Khác" chỉ chứa số để Excel cộng được)
function khacNamesHtml(khac) {
  const arr = khac || [];
  return arr.length ? '<span class="khac-names">' + escapeHtml(arr.join(", ")) + "</span>" : "";
}

function renderTable(list) {
  const tbody = document.getElementById("calendarViolationList");

  tbody.innerHTML = "";

  list.forEach((v, i) => {
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${escapeHtml(v.maSV)}</td>
      <td>${escapeHtml(v.hoTen)}</td>
      <td>${escapeHtml(v.lop)}</td>
      <td>${escapeHtml(v.khoaHoc)}</td>
      <td>${escapeHtml(v.khoa)}</td>
      <td>${escapeHtml(v.ngay)}</td>
      <td>${v["Mang dép"]}</td>
      <td>${v["Đi trễ"]}</td>
      <td>${v["Hút thuốc"]}</td>
      <td>${v["Sai đồng phục"]}</td>
      <td>${v["Không thẻ sinh viên"]}</td>
      <td>${v["Vắng có phép"]}</td>
      <td>${v["Vắng không phép"]}</td>
      <td>${v["Vắng chào cờ"]}</td>
      <td>${(v.khac || []).length}</td>
      <td class="khac-cell">${khacNamesHtml(v.khac)}</td>
      <td><b>${v.tong}</b></td>
    `;

    decorateViolationRow(tr, "violationTable", 7);
    tbody.appendChild(tr);
  });

  document.getElementById("totalCount").innerText =
    "Tổng số lỗi: " + list.reduce((s, v) => s + v.tong, 0);
}

async function loadMultiDays({ force = false } = {}) {
  if (selectedDates.length === 0) {
    document.getElementById("calendarViolationList").innerHTML = "";
    document.getElementById("totalCount").innerText = "";
    updateDataLoadedAt("dataLoadedAt", false);
    return;
  }

  try {
    // Ngày gần tải mới; ngày cũ dùng cache trong TTL nếu có.
    const { list: allData, usedCache } = await getSelectedViolations({ force });
    const grouped = groupViolations(allData);
    renderTable(grouped);
    updateDataLoadedAt("dataLoadedAt", usedCache);
    refreshDayBadges();
  } catch (e) {
    console.error(e);
    notify(
      "Lỗi tải dữ liệu.\nNếu Firebase yêu cầu tạo index, mở link trong Console (F12) (nhớ chọn đúng cơ sở tương ứng).\n" +
      (e.message || e)
    );
  }
}

function handleDateClick(cell) {
  const day = Number(cell.dataset.day);
  const month = Number(cell.dataset.month);
  const year = Number(cell.dataset.year);

  // Tạo key để so sánh
  const key = `${year}-${month}-${day}`;

  // Kiểm tra ngày này đã được chọn chưa
  const index = selectedDates.findIndex(
    d => `${d.year}-${d.month}-${d.day}` === key
  );

  if (index >= 0) {
    // 👉 ĐÃ CHỌN → BỎ CHỌN
    selectedDates.splice(index, 1);
    cell.classList.remove("active");
  } else {
    // 👉 CHƯA CHỌN → THÊM
    selectedDates.push({ day, month, year });
    cell.classList.add("active");
  }

  // Load dữ liệu theo nhiều ngày
  updateSelectedDaysLabel();

  loadMultiDays();
}

function updateSelectedDaysLabel() {
  const label = document.getElementById("selectedDaysLabel");

  if (selectedDates.length === 0) {
    label.innerText = "Các ngày đã chọn: —";
    return;
  }

  // Sắp xếp ngày tăng dần
  const sorted = [...selectedDates].sort((a, b) => {
    const d1 = new Date(a.year, a.month - 1, a.day);
    const d2 = new Date(b.year, b.month - 1, b.day);
    return d1 - d2;
  });

  // Định dạng dd/mm/yyyy
  const text = sorted
    .map(d =>
      `${String(d.day).padStart(2, "0")}/${String(d.month).padStart(2, "0")}/${d.year}`
    )
    .join(", ");

  label.innerText = "Các ngày đã chọn: " + text;
}

/* ===== CHỌN NHANH CẢ THÁNG / BỎ CHỌN ===== */
function selectAllMonth() {
  // Chọn hết các ngày đang hiển thị trên lịch (tháng đang xem)
  const cells = document.querySelectorAll("#calendar-body td[data-day]");
  let added = 0;

  cells.forEach(cell => {
    const day = Number(cell.dataset.day);
    const month = Number(cell.dataset.month);
    const year = Number(cell.dataset.year);

    const key = `${year}-${month}-${day}`;
    const exists = selectedDates.findIndex(
      d => `${d.year}-${d.month}-${d.day}` === key
    );

    if (exists < 0) {
      selectedDates.push({ day, month, year });
      cell.classList.add("active");
      added++;
    }
  });

  if (added === 0 && selectedDates.length > 0) {
    notify("Cả tháng này đã được chọn rồi!");
  }

  updateSelectedDaysLabel();
  loadMultiDays();
}

function clearSelection() {
  selectedDates = [];
  document.querySelectorAll("#calendar-body td.active").forEach(c => c.classList.remove("active"));
  updateSelectedDaysLabel();
  loadMultiDays();
}

document.getElementById("selectAllMonth").addEventListener("click", selectAllMonth);
document.getElementById("clearSelection").addEventListener("click", clearSelection);

const refreshCalendarBtn = document.getElementById("refreshCalendar");
if (refreshCalendarBtn) {
  refreshCalendarBtn.addEventListener("click", () => {
    // Xóa cache của các ngày đang chọn rồi tải lại từ Firebase
    selectedDates.forEach((d) => {
      const dateStr = dayKey(d);
      dateMemory.delete(COSO + "|" + dateStr);
      try {
        localStorage.removeItem(dayCacheKey(dateStr));
      } catch {
        /* ignore */
      }
    });
    loadMultiDays({ force: true });
  });
}
// Excel: đổi ô "chữ số" thành số thật để dùng được SUM / công thức
function coerceNumericCells(ws) {
  Object.keys(ws).forEach(addr => {
    if (addr.charAt(0) === "!") return;
    const cell = ws[addr];
    if (!cell || cell.t !== "s" || typeof cell.v !== "string") return;
    const s = cell.v.trim();
    // chỉ nhận số thuần (tránh đổi nhầm mã SV / ngày / lớp)
    if (/^-?\d{1,9}(\.\d+)?$/.test(s)) {
      cell.t = "n";
      cell.v = Number(s);
      delete cell.w;
    }
  });
  return ws;
}

async function exportTableToExcel(tableId, sheetName, fileNamePrefix) {
    const table = document.getElementById(tableId);

    if (!table || table.rows.length <= 1) {
        notify("Không có dữ liệu để xuất!", "warn");
        return;
    }

    try {
        notify("Đang chuẩn bị file Excel…", "info");
        const XLSX = await loadXlsx();

        const aoa = [[ "Cơ sở: " + COSO ]];
        table.querySelectorAll("tr").forEach(tr => {
            // textContent không bị ảnh hưởng bởi CSS thẻ trên điện thoại
            aoa.push(Array.from(tr.children).map(td => td.textContent.trim()));
        });

        const ws = coerceNumericCells(XLSX.utils.aoa_to_sheet(aoa));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        const fileName = fileNamePrefix + "_" + COSO.replace(" ", "_") + "_" +
            new Date().toISOString().slice(0, 10) + ".xlsx";
        XLSX.writeFile(wb, fileName);
        notify("Đã xuất " + (aoa.length - 2) + " bản ghi.", "success");
    } catch (e) {
        notify("Xuất Excel thất bại: " + (e.message || e), "error");
    }
}

document.getElementById("exportExcelBtn").addEventListener("click", () => {
    exportTableToExcel("violationTable", "Vi phạm", "vi_pham");
});
function groupMultiDays(data) {
  const map = {};

  data.forEach(v => {
    const key = v.maSV + "_" + v.lop + "_" + v.khoa + "_" + v.khoaHoc;

    const temp = aggregateOne(v);

    if (!map[key]) {
      map[key] = {
        maSV: v.maSV,
        hoTen: v.hoTen,
        lop: v.lop,
        khoa: v.khoa,
        khoaHoc: v.khoaHoc,
        tong: 0,
        khac: []
      };

      // init = 0
      VIOLATION_TYPES.forEach(t => {
        map[key][t] = 0;
      });
    }

    VIOLATION_TYPES.forEach(t => {
      map[key][t] += temp[t];
    });

    map[key].khac.push(...temp.khac);
    map[key].tong += temp.tong;
  });

  return Object.values(map);
}
function renderMergeTable(list) {
  const tbody = document.getElementById("mergeList");
  tbody.innerHTML = "";

  list.forEach((v, i) => {
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${escapeHtml(v.maSV)}</td>
      <td>${escapeHtml(v.hoTen)}</td>
      <td>${escapeHtml(v.lop)}</td>
      <td>${escapeHtml(v.khoaHoc)}</td>
      <td>${escapeHtml(v.khoa)}</td>
      <td>${v["Mang dép"]}</td>
      <td>${v["Đi trễ"]}</td>
      <td>${v["Hút thuốc"]}</td>
      <td>${v["Sai đồng phục"]}</td>
      <td>${v["Không thẻ sinh viên"]}</td>
      <td>${v["Vắng có phép"]}</td>
      <td>${v["Vắng không phép"]}</td>
      <td>${v["Vắng chào cờ"]}</td>
      <td>${(v.khac || []).length}</td>
      <td class="khac-cell">${khacNamesHtml(v.khac)}</td>
      <td><b>${v.tong}</b></td>
    `;

    decorateViolationRow(tr, "mergeTable", 6);
    tbody.appendChild(tr);
  });
}
document.getElementById("mergeBtn").addEventListener("click", async () => {

  if (selectedDates.length === 0) {
    notify("Hãy chọn ngày trước!");
    return;
  }

  try {
    // Ngày gần luôn tải mới; chỉ ngày cũ còn TTL mới dùng lại cache.
    const { list: allData, usedCache } = await getSelectedViolations();
    const merged = groupMultiDays(allData);
    renderMergeTable(merged);
    updateDataLoadedAt("mergeDataLoadedAt", usedCache);
  } catch (e) {
    console.error(e);
    notify(
      "Lỗi gộp dữ liệu.\nNếu Firebase yêu cầu tạo index, mở link trong Console (F12).\n" +
      (e.message || e)
    );
  }
});
document.getElementById("exportExcelBtn2").addEventListener("click", () => {
    exportTableToExcel("mergeTable", "Bảng gộp", "bang_gop");
});
