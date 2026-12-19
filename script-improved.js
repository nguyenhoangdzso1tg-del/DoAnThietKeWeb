/* =========================================================
   SCRIPT.JS CẢI TIẾN - Tích hợp Realtime Sync & Presence
   
   CÁCH SỬ DỤNG:
   1. Thay thế import trong calendar.html:
      <script type="module" src="script-improved.js"></script>
   
   2. Hoặc copy các phần được đánh dấu ⭐ vào script.js hiện tại
   ========================================================= */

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

// ⭐ THÊM IMPORT MỚI
import { setupPresence } from "./presence.js";
import { 
  attachRealtimeListeners, 
  startRealtimeScheduler,
  stopRealtimeListeners 
} from "./realtime-sync.js";

/* ===== XÁC THỰC & QUYỀN ===== */
const profile = await requireApproved({
  requireRole: ["admin", "manager"]
});
if (!profile) {
  await new Promise(() => {});
}
applyProfileUI(profile);

function notify(message, type) {
  if (typeof window.uiToast === "function") window.uiToast(message, type);
  else console.log("[thông báo]", message);
}

/* ===== CƠ SỞ ===== */
const CFG = window.APP_CONFIG || {};
const COSO_CVA = CFG.COSO_CVA || "Chu Văn An";
const COSO_MC = CFG.COSO_MC || "Mạc Cửu";
const COSO = profile.coso || localStorage.getItem("coso") || "";
if (!COSO) window.location.href = "login.html";

const cosoLineEl = document.getElementById("cosoLine");
if (cosoLineEl) cosoLineEl.textContent = "Cơ sở: " + COSO;

/* ===== ⭐ CACHE CẢI TIẾN - TTL dài hơn cho ngày cũ ===== */
const DAY_CACHE_PREFIX = "vp_day_v1_";
const DAY_CACHE_TTL_RECENT = 10 * 60 * 1000;              // 10 phút cho ngày gần
const DAY_CACHE_TTL_OLD = 7 * 24 * 60 * 60 * 1000;       // 7 ngày cho ngày cũ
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
    /* localStorage đầy */
  }
}

// ⭐ SỬA: TTL khác nhau cho ngày gần và ngày cũ
function isFreshDay(entry, dateStr) {
  if (!entry || !entry.at) return false;
  const isRecent = isRecentDate(dateStr);
  const ttl = isRecent ? DAY_CACHE_TTL_RECENT : DAY_CACHE_TTL_OLD;
  return Date.now() - entry.at < ttl;
}

async function fetchViolationsForDate(d, { force = false } = {}) {
  const dateStr = dayKey(d);
  const memKey = COSO + "|" + dateStr;
  const isRecent = isRecentDate(dateStr);
  const key = dayCacheKey(dateStr);

  // ⭐ Ngày cũ: ưu tiên cache (TTL 7 ngày)
  if (!force && !isRecent) {
    const memoryEntry = dateMemory.get(memKey);
    if (isFreshDay(memoryEntry, dateStr) && Array.isArray(memoryEntry.list)) {
      console.log("📦 Dùng cache RAM cho ngày cũ:", dateStr);
      return { list: memoryEntry.list, fromCache: true };
    }
    dateMemory.delete(memKey);

    const cached = readDayCache(key);
    if (isFreshDay(cached, dateStr) && Array.isArray(cached.list)) {
      console.log("📦 Dùng cache localStorage cho ngày cũ:", dateStr);
      dateMemory.set(memKey, cached);
      return { list: cached.list, fromCache: true };
    }
  }

  // Ngày gần: vẫn check cache nhưng TTL ngắn hơn
  if (!force && isRecent) {
    const memoryEntry = dateMemory.get(memKey);
    if (isFreshDay(memoryEntry, dateStr) && Array.isArray(memoryEntry.list)) {
      console.log("📦 Dùng cache RAM cho ngày gần:", dateStr);
      return { list: memoryEntry.list, fromCache: true };
    }
  }

  // Fetch từ Firebase
  console.log("🔥 Tải từ Firebase:", dateStr);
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

/* ===== LỊCH ===== */
let selectedDates = [];
let today = new Date();
let currentMonth = today.getMonth();
let currentYear = today.getFullYear();

const monthYearLabel = document.getElementById('monthYear');
const calendarBody = document.getElementById('calendar-body');

const months = [
    "Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4",
    "Tháng 5", "Tháng 6", "Tháng 7", "Tháng 8",
    "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12"
];

function renderCalendar(month, year) {
    calendarBody.innerHTML = '';
    let firstDay = new Date(year, month, 1).getDay();
    let daysInMonth = new Date(year, month + 1, 0).getDate();

    let date = 1;
    for (let i = 0; i < 6; i++) {
        let row = document.createElement('tr');
        for (let j = 0; j < 7; j++) {
            let cell = document.createElement('td');
            if (i === 0 && j < firstDay) {
                cell.classList.add('inactive');
            } else if (date > daysInMonth) {
                cell.classList.add('inactive');
            } else {
                cell.textContent = "";
                const dayNum = document.createElement("span");
                dayNum.className = "day-num";
                dayNum.textContent = date;
                cell.appendChild(dayNum);

                cell.dataset.day = date;
                cell.dataset.month = month + 1;
                cell.dataset.year = year;

                cell.addEventListener("click", () => {
                    handleDateClick(cell);
                });

                const dateKeyStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
                if (selectedDates.some(d => dayKey(d) === dateKeyStr)) {
                    cell.classList.add("active");
                }

                date++;
            }
            row.appendChild(cell);
        }
        calendarBody.appendChild(row);
    }
    monthYearLabel.innerText = months[month] + ' ' + year;
    refreshDayBadges();
}

function refreshDayBadges() {
  document.querySelectorAll("#calendar-body td[data-day]").forEach(cell => {
    const old = cell.querySelector(".day-badge");
    if (old) old.remove();

    const dateStr = cell.dataset.year + "-" +
      String(cell.dataset.month).padStart(2, "0") + "-" +
      String(cell.dataset.day).padStart(2, "0");

    const cached = readDayCache(dayCacheKey(dateStr));
    const memoryEntry = dateMemory.get(COSO + "|" + dateStr);
    const memoryFresh = memoryEntry && isFreshDay(memoryEntry, dateStr) && Array.isArray(memoryEntry.list);
    const cachedFresh = cached && isFreshDay(cached, dateStr) && Array.isArray(cached.list);
    const list = memoryFresh ? memoryEntry.list : (cachedFresh ? cached.list : []);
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

  VIOLATION_TYPES.forEach(type => {
    result[type] = 0;
  });

  result.khac = [];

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
    const { list: allData, usedCache } = await getSelectedViolations({ force });
    const grouped = groupViolations(allData);
    renderTable(grouped);
    updateDataLoadedAt("dataLoadedAt", usedCache);
    refreshDayBadges();
  } catch (e) {
    console.error(e);
    notify(
      "Lỗi tải dữ liệu.\nNếu Firebase yêu cầu tạo index, mở link trong Console (F12).\n" +
      (e.message || e)
    );
  }
}

function renderSelectedDaysFromMemory() {
  if (selectedDates.length === 0) return;
  const allData = [];
  for (const d of selectedDates) {
    const entry = dateMemory.get(COSO + "|" + dayKey(d));
    if (!entry || !Array.isArray(entry.list)) {
      // Có ngày chưa nằm trong RAM (hiếm) → tải bù bằng cache/Firebase.
      loadMultiDays();
      return;
    }
    allData.push(...entry.list);
  }
  renderTable(groupViolations(allData));
  updateDataLoadedAt("dataLoadedAt", true);
  refreshDayBadges();
}

function onRealtimeDataChanged(dateStr, snapshot) {
  if (!snapshot) {
    loadMultiDays();
    return;
  }

  // Dùng luôn dữ liệu snapshot của riêng ngày hôm nay → KHÔNG đọc lại Firebase.
  const list = [];
  snapshot.forEach((doc) => {
    list.push({ id: doc.id, ...doc.data() });
  });
  const loadedAt = Date.now();
  const memKey = COSO + "|" + dateStr;
  dateMemory.set(memKey, { at: loadedAt, list });
  writeDayCache(dayCacheKey(dateStr), list, loadedAt);

  renderSelectedDaysFromMemory();
}

// ⭐ XỬ LÝ CLICK NGÀY - Tích hợp Realtime
function handleDateClick(cell) {
  const day = Number(cell.dataset.day);
  const month = Number(cell.dataset.month);
  const year = Number(cell.dataset.year);

  const key = `${year}-${month}-${day}`;
  const index = selectedDates.findIndex(
    d => `${d.year}-${d.month}-${d.day}` === key
  );

  if (index >= 0) {
    selectedDates.splice(index, 1);
    cell.classList.remove("active");
  } else {
    selectedDates.push({ day, month, year });
    cell.classList.add("active");
  }

  updateSelectedDaysLabel();
  loadMultiDays();
  
  // ⭐ BẬT REALTIME CHO NGÀY ĐƯỢC CHỌN
  attachRealtimeListeners({
    coso: COSO,
    selectedDates: selectedDates,
    dateKeyFunction: dayKey,
    onDataChanged: onRealtimeDataChanged
  });
}

function updateSelectedDaysLabel() {
  const label = document.getElementById("selectedDaysLabel");
  if (selectedDates.length === 0) {
    label.innerText = "Các ngày đã chọn: —";
    return;
  }

  const sorted = [...selectedDates].sort((a, b) => {
    const d1 = new Date(a.year, a.month - 1, a.day);
    const d2 = new Date(b.year, b.month - 1, b.day);
    return d1 - d2;
  });

  const text = sorted
    .map(d =>
      `${String(d.day).padStart(2, "0")}/${String(d.month).padStart(2, "0")}/${d.year}`
    )
    .join(", ");

  label.innerText = "Các ngày đã chọn: " + text;
}

function selectAllMonth() {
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
  
  // ⭐ BẬT REALTIME
  attachRealtimeListeners({
    coso: COSO,
    selectedDates: selectedDates,
    dateKeyFunction: dayKey,
    onDataChanged: onRealtimeDataChanged
  });
}

function clearSelection() {
  selectedDates = [];
  document.querySelectorAll("#calendar-body td.active").forEach(c => c.classList.remove("active"));
  updateSelectedDaysLabel();
  loadMultiDays();
  
  // ⭐ TẮT REALTIME KHI BỎ CHỌN
  stopRealtimeListeners();
}

document.getElementById("selectAllMonth").addEventListener("click", selectAllMonth);
document.getElementById("clearSelection").addEventListener("click", clearSelection);

const refreshCalendarBtn = document.getElementById("refreshCalendar");
if (refreshCalendarBtn) {
  refreshCalendarBtn.addEventListener("click", () => {
    selectedDates.forEach((d) => {
      const dateStr = dayKey(d);
      dateMemory.delete(COSO + "|" + dateStr);
      try {
        localStorage.removeItem(dayCacheKey(dateStr));
      } catch {}
    });
    loadMultiDays({ force: true });
  });
}

// Excel export (giữ nguyên code cũ)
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

/* ===== ⭐ KHỞI ĐỘNG PRESENCE & REALTIME SCHEDULER ===== */
(async () => {
  try {
    // Setup presence (hiển thị ai đang online)
    await setupPresence(profile);
    
    // Bật scheduler tự động bật/tắt realtime theo giờ
    startRealtimeScheduler({
      coso: COSO,
      selectedDates: () => selectedDates, // Function để lấy danh sách mới nhất
      dateKeyFunction: dayKey,
      onDataChanged: onRealtimeDataChanged
    });
    
    console.log("✅ Đã khởi động Presence & Realtime Scheduler");
  } catch (e) {
    console.warn("⚠️ Lỗi khởi động tính năng nâng cao:", e);
  }
})();
