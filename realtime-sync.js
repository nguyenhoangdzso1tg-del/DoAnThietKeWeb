/* =========================================================
   REALTIME SYNC THÔNG MINH - Chỉ hoạt động giờ làm việc
   Tối ưu cho trường học: 6h sáng → 5h chiều
   ========================================================= */

import { db } from "./firebase.js";
import {
  collection,
  query,
  where,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

/* ===== CẤU HÌNH GIỜ LÀM VIỆC ===== */
const WORK_HOURS = {
  start: 6,  // 6h sáng
  end: 17    // 5h chiều (17h)
};

/* ===== KIỂM TRA GIỜ LÀM VIỆC ===== */
export function isWorkingHours() {
  const now = new Date();
  const hour = now.getHours();
  return hour >= WORK_HOURS.start && hour < WORK_HOURS.end;
}

/* ===== QUẢN LÝ REALTIME LISTENERS ===== */
let realtimeUnsubscribers = [];
let realtimeCheckInterval = null;
let activeListenerKey = "";

/* Lấy ngày hôm nay dạng YYYY-MM-DD */
function getTodayStr() {
  const d = new Date();
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function unsubscribeAll() {
  realtimeUnsubscribers.forEach(unsub => {
    try {
      unsub();
    } catch (e) {
      console.warn("Lỗi khi tắt listener:", e);
    }
  });
  realtimeUnsubscribers = [];
  activeListenerKey = "";
}

/* ===== GẮN REALTIME LISTENER (CHỈ CHO HÔM NAY) ===== */
export function attachRealtimeListeners(options = {}) {
  const {
    coso,
    selectedDates = [],
    onDataChanged,
    dateKeyFunction
  } = options;

  const toDateStr = (d) => dateKeyFunction ? dateKeyFunction(d) :
    `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

  // Không có nhu cầu nghe (ngoài giờ / chưa chọn hôm nay / đổi cơ sở) → tắt listener cũ.
  const inWorkHours = isWorkingHours();
  const todayStr = getTodayStr();
  const hasTodaySelected = inWorkHours && !!coso && selectedDates.some(d => toDateStr(d) === todayStr);
  const wantedKey = hasTodaySelected ? coso + "|" + todayStr : "";

  if (!wantedKey) {
    unsubscribeAll();
    if (!inWorkHours) console.log("⏰ Ngoài giờ làm việc (6h-17h) → KHÔNG bật realtime listener");
    else if (coso && selectedDates.length > 0) console.log("📅 Không có ngày hôm nay được chọn → KHÔNG cần realtime");
    return;
  }

  // Đã nghe đúng cơ sở + đúng hôm nay rồi thì giữ nguyên (chọn thêm ngày khác
  // không được làm listener đọc lại toàn bộ dữ liệu hôm nay).
  if (wantedKey === activeListenerKey && realtimeUnsubscribers.length > 0) return;

  unsubscribeAll();
  console.log("🔴 BẬT REALTIME LISTENER cho hôm nay:", todayStr);

  const q = query(
    collection(db, "violations"),
    where("coso", "==", coso),
    where("ngay", "==", todayStr)
    // Bỏ orderBy để không cần composite index
  );

  const unsub = onSnapshot(q,
    (snapshot) => {
      console.log("📡 Có thay đổi dữ liệu từ người khác (", snapshot.size, "bản ghi )");
      if (onDataChanged) onDataChanged(todayStr, snapshot);
    },
    (error) => {
      console.warn("❌ Lỗi realtime listener:", error);
    }
  );

  activeListenerKey = wantedKey;
  realtimeUnsubscribers.push(unsub);
}

/* ===== TỰ ĐỘNG BẬT/TẮT REALTIME THEO GIỜ ===== */
export function startRealtimeScheduler(options = {}) {
  const {
    coso,
    selectedDates,
    onDataChanged,
    dateKeyFunction
  } = options;

  // Hủy scheduler cũ (không đụng tới listener — tick sẽ tự xử lý)
  if (realtimeCheckInterval) {
    clearInterval(realtimeCheckInterval);
  }

  const tick = () => {
    if (!isWorkingHours()) {
      if (realtimeUnsubscribers.length > 0) {
        console.log("🌙 HẾT giờ làm việc → TẮT realtime listener");
        unsubscribeAll();
      }
      return;
    }
    // attachRealtimeListeners idempotent: giữ nguyên nếu vẫn đúng cơ sở + hôm nay,
    // nên gọi lại mỗi 5 phút để bắt kịp sang ngày mới / đổi lựa chọn.
    attachRealtimeListeners({
      coso,
      selectedDates: typeof selectedDates === "function" ? selectedDates() : selectedDates,
      onDataChanged,
      dateKeyFunction
    });
  };

  // Kiểm tra mỗi 5 phút. Scheduler luôn chạy tới khi đóng tab để sáng hôm sau
  // tự bật lại listener (trước đây bị tắt vĩnh viễn lúc 17h).
  realtimeCheckInterval = setInterval(tick, 5 * 60 * 1000);
}

/* ===== TẮT TẤT CẢ LISTENERS (giữ scheduler để sáng mai tự bật lại) ===== */
export function stopRealtimeListeners() {
  unsubscribeAll();
}

/* ===== TẮT HẲN CẢ LISTENERS + SCHEDULER (dùng khi đóng tab) ===== */
export function stopRealtimeScheduler() {
  unsubscribeAll();
  if (realtimeCheckInterval) {
    clearInterval(realtimeCheckInterval);
    realtimeCheckInterval = null;
  }
}

/* ===== DỌN DẸP KHI ĐÓNG TAB ===== */
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    stopRealtimeScheduler();
  });
}

/* ===== HIỂN THỊ TRẠNG THÁI REALTIME ===== */
export function showRealtimeStatus() {
  const isActive = realtimeUnsubscribers.length > 0;
  const isWork = isWorkingHours();
  
  return {
    active: isActive,
    workingHours: isWork,
    listeners: realtimeUnsubscribers.length,
    status: isActive ? "🔴 Đang đồng bộ real-time" : 
            isWork ? "⚪ Chờ đồng bộ" : "🌙 Ngoài giờ làm việc"
  };
}
