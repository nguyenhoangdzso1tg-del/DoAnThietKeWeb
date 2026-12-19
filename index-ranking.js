/* =========================================================
   BẢNG XẾP HẠNG NGƯỜI NHẬP (tách khỏi index.html)
   ========================================================= */
import { db } from "./firebase.js";
import { canManage, getCachedProfile } from "./app-auth.js";
import {
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

// Bảng xếp hạng chỉ dành cho admin/quản lí: người dùng thường không mở được
// để khỏi phát sinh thêm lượt đọc collection violations.
function canViewRanking() {
  const profile = window.currentProfile || getCachedProfile();
  return !!(profile && canManage(profile));
}

function rankCoso() {
  // Đọc tại thời điểm tải bảng xếp hạng (sau khi app-auth đã ghi localStorage).
  return localStorage.getItem("coso") || "Chu Văn An";
}
const RANK_PAGE = 1000;
const RANK_CACHE_MS = 60 * 1000;

let rankPeriod = "month"; // "week" | "month"
let rankCache = null;
let rankCacheKey = "";
let rankCacheAt = 0;
let rankLoading = false;

// Gộp tên không phân biệt HOA/thường, bỏ khoảng trắng thừa
function normName(s) {
  return String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
}
// Tách "Đi trễ, Hút thuốc, Mang dép" → ["Đi trễ", "Hút thuốc", "Mang dép"]
function splitLoi(vipham) {
  return String(vipham || "").split(",").map(s => s.trim()).filter(Boolean);
}
function fmtDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + m + "-" + day;
}
// Tuần tính từ thứ Hai → Chủ nhật
function currentWeekRange() {
  const now = new Date();
  const diffToMonday = (now.getDay() + 6) % 7;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return { start: fmtDate(start), end: fmtDate(end) };
}

async function loadRanking(force) {
  if (!canViewRanking()) return;
  const listEl = document.getElementById("rankList");
  if (!listEl || rankLoading) return;

  const rankingCoso = rankCoso();
  const nowD = new Date();
  const y = nowD.getFullYear();
  const m = nowD.getMonth();
  const monthKey = y + "-" + String(m + 1).padStart(2, "0");
  const monthStart = monthKey + "-01";
  const monthEnd = fmtDate(new Date(y, m + 1, 0));
  const week = currentWeekRange();
  const cacheKey = [rankingCoso, monthKey, week.start, week.end].join("|");

  if (!force && rankCache && rankCacheKey === cacheKey && Date.now() - rankCacheAt < RANK_CACHE_MS) {
    renderRanking(rankCache);
    return;
  }
  rankLoading = true;
  listEl.innerHTML = '<div class="text-center text-gray-600 py-6">Đang tải...</div>';
  try {
    // Chỉ đọc đúng khoảng ngày cần xếp hạng, đúng cơ sở (dùng index coso + ngay).
    const rangeStart = week.start < monthStart ? week.start : monthStart;
    const rangeEnd = week.end > monthEnd ? week.end : monthEnd;

    const map = new Map();
    let last = null;
    let pages = 0;

    while (pages < 30) {
      const constraints = [
        where("coso", "==", rankingCoso),
        where("ngay", ">=", rangeStart),
        where("ngay", "<=", rangeEnd),
        orderBy("ngay"),
        limit(RANK_PAGE)
      ];
      if (last) constraints.splice(4, 0, startAfter(last));

      const snap = await getDocs(query(collection(db, "violations"), ...constraints));

      snap.forEach(doc => {
        const v = doc.data();
        const ngay = String(v.ngay || "");
        const inMonth = ngay.startsWith(monthKey);
        const inWeek = ngay >= week.start && ngay <= week.end;
        if (!inMonth && !inWeek) return;

        const raw = String(v.nguoiNhap || "").trim();
        if (!raw) return;

        const key = normName(raw);
        if (!map.has(key)) {
          map.set(key, {
            name: raw.replace(/\s+/g, " "),
            countMonth: 0, countWeek: 0,   // số DÒNG đã nhập
            loiMonth: 0, loiWeek: 0        // số LỖI bắt được
          });
        }
        const item = map.get(key);
        const lois = splitLoi(v.vipham);
        if (inMonth) {
          item.countMonth++;              // 1 bản ghi = 1 dòng
          item.loiMonth += lois.length;   // "Đi trễ, Hút thuốc, Mang dép" = 3 lỗi
        }
        if (inWeek) {
          item.countWeek++;
          item.loiWeek += lois.length;
        }
      });

      pages++;
      if (snap.size < RANK_PAGE) break;
      last = snap.docs[snap.docs.length - 1];
    }

    rankCache = [...map.values()];
    rankCacheKey = cacheKey;
    rankCacheAt = Date.now();
    renderRanking(rankCache);
  } catch (e) {
    console.error(e);
    listEl.innerHTML = '<div class="text-center text-red-500 py-6">Không tải được dữ liệu. Kiểm tra mạng rồi thử lại.</div>';
  } finally {
    rankLoading = false;
  }
}

function renderRanking(list) {
  const el = document.getElementById("rankList");
  if (!el) return;
  const isMonth = rankPeriod === "month";
  const countKey = isMonth ? "countMonth" : "countWeek";
  const noteEl = document.getElementById("rankNote");
  if (noteEl) {
    noteEl.textContent = isMonth
      ? "Xếp theo số dòng đã nhập. Hết tháng tự reset."
      : "Xếp theo số dòng đã nhập. Hết tuần tự reset.";
  }

  const sorted = list
    .map(x => ({ name: x.name, rows: x[countKey] || 0 }))
    .filter(x => x.rows > 0)
    .sort((a, b) => b.rows - a.rows);

  el.innerHTML = "";
  if (sorted.length === 0) {
    el.innerHTML = '<div class="text-center text-gray-600 py-6">Chưa có dữ liệu trong kỳ này.</div>';
    return;
  }

  sorted.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "flex items-center gap-3 p-2 rounded-lg bg-gray-50 border border-gray-100";

    const badge = document.createElement("div");
    badge.className = "rank-badge";
    badge.setAttribute("aria-label", "Hạng " + (i + 1));

    const number = document.createElement("span");
    number.className = "rank-number" + (i < 3 ? " rank-" + (i + 1) : "");
    number.textContent = String(i + 1);
    badge.appendChild(number);

    const wrap = document.createElement("div");
    wrap.className = "flex-1 min-w-0";
    const name = document.createElement("div");
    name.className = "font-semibold text-gray-800 truncate";
    name.textContent = item.name;

    const sub = document.createElement("div");
    sub.className = "text-xs text-gray-600";
    sub.textContent = "số dòng đã nhập";
    wrap.appendChild(name);
    wrap.appendChild(sub);

    const num = document.createElement("div");
    num.className = "text-xl font-bold " + (i === 0 ? "text-amber-500" : "text-gray-700");
    num.textContent = item.rows;
    num.setAttribute("aria-label", item.rows + " dòng");

    row.append(badge, wrap, num);
    el.appendChild(row);
  });
}

export function setRankPeriod(p) {
  rankPeriod = p;
  const weekBtn = document.getElementById("rankWeek");
  const monthBtn = document.getElementById("rankMonth");
  if (weekBtn) weekBtn.classList.toggle("active", p === "week");
  if (monthBtn) monthBtn.classList.toggle("active", p === "month");
  loadRanking(false);
}

function onRankKey(e) {
  if (e.key === "Escape") closeRanking();
}

export function openRanking() {
  if (!canViewRanking()) return;
  const modal = document.getElementById("rankingModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  document.addEventListener("keydown", onRankKey);
  const closeBtn = document.getElementById("rankCloseBtn");
  if (closeBtn) closeBtn.focus();
  loadRanking(false);
}

export function closeRanking() {
  const modal = document.getElementById("rankingModal");
  if (modal) modal.classList.add("hidden");
  document.removeEventListener("keydown", onRankKey);
}

function initRanking() {
  const on = (id, event, handler) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
  };
  on("rankOverlay", "click", closeRanking);
  on("rankCloseBtn", "click", closeRanking);
  on("rankWeek", "click", () => setRankPeriod("week"));
  on("rankMonth", "click", () => setRankPeriod("month"));
}

initRanking();
