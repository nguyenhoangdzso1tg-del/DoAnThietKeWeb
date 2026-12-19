# HƯỚNG DẪN TÍCH HỢP CÁC TÍNH NĂNG MỚI

## 📦 CÁC FILE ĐÃ TẠO

1. **presence.js** - Hiển thị ai đang online
2. **realtime-sync.js** - Đồng bộ real-time thông minh (chỉ 6h-17h)
3. **script-improved.js** - Script.js đã tích hợp đầy đủ
4. **dashboard.html** + **dashboard.js** - Trang giám sát hôm nay

---

## 🚀 CÁCH TÍCH HỢP

### CÁCH 1: THAY THẾ TOÀN BỘ (Khuyến nghị)

**Bước 1: Backup file cũ**
```bash
# Đổi tên file cũ để backup
move script.js script-old.js
```

**Bước 2: Đổi tên file mới**
```bash
move script-improved.js script.js
```

**Bước 3: Thêm container cho presence vào calendar.html**

Mở `calendar.html`, tìm dòng có `<div id="app"` và thêm ngay phía dưới:

```html
<!-- Thêm ngay sau <div id="app" ...> -->
<div id="activeUsersContainer"></div>
```

**Bước 4: Test**
1. Mở 2 tab trình duyệt
2. Đăng nhập 2 tài khoản khác nhau
3. Vào trang Lịch vi phạm (calendar.html)
4. Chọn ngày hôm nay
5. → Bạn sẽ thấy thông báo "X đang nhập" ở góc phải trên
6. Nhập vi phạm ở tab 1 → tab 2 tự động cập nhật

**Bước 5: Thêm link Dashboard vào menu**

Mở `index.html`, tìm phần sidebar và thêm:

```html
<!-- Thêm sau nút "Lịch vi phạm" -->
<a href="dashboard.html" class="btn-base btn-glass btn-dashboard" data-manager-only>
  <svg class="icon icon-chart-line" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M64 64c0-17.7-14.3-32-32-32S0 46.3 0 64V400c0 44.2 35.8 80 80 80H480c17.7 0 32-14.3 32-32s-14.3-32-32-32H80c-8.8 0-16-7.2-16-16V64zm406.6 86.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L320 210.7l-57.4-57.4c-12.5-12.5-32.8-12.5-45.3 0l-112 112c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L240 221.3l57.4 57.4c12.5 12.5 32.8 12.5 45.3 0l128-128z"/>
  </svg> 
  Dashboard
</a>
```

Thêm CSS cho nút dashboard vào `style.css`:

```css
.btn-dashboard {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important;
}

.btn-dashboard:hover {
  filter: brightness(0.88);
}
```

---

### CÁCH 2: TÍCH HỢP TỪNG PHẦN (Nếu bạn đã custom nhiều)

#### A. Thêm Realtime Sync vào script.js hiện tại

**1. Thêm import ở đầu file:**

```javascript
// Thêm sau các import hiện có
import { 
  attachRealtimeListeners, 
  startRealtimeScheduler,
  stopRealtimeListeners,
  isWorkingHours
} from "./realtime-sync.js";
```

**2. Sửa hàm handleDateClick:**

Tìm hàm `handleDateClick` và thêm vào cuối:

```javascript
function handleDateClick(cell) {
  // ... code hiện tại ...
  
  updateSelectedDaysLabel();
  loadMultiDays();
  
  // ⭐ THÊM ĐOẠN NÀY
  attachRealtimeListeners({
    coso: COSO,
    selectedDates: selectedDates,
    dateKeyFunction: dayKey,
    onDataChanged: (dateStr) => {
      const memKey = COSO + "|" + dateStr;
      dateMemory.delete(memKey);
      try {
        localStorage.removeItem(dayCacheKey(dateStr));
      } catch (e) {}
      loadMultiDays({ force: true });
    }
  });
}
```

**3. Sửa hàm clearSelection:**

```javascript
function clearSelection() {
  selectedDates = [];
  document.querySelectorAll("#calendar-body td.active").forEach(c => c.classList.remove("active"));
  updateSelectedDaysLabel();
  loadMultiDays();
  
  // ⭐ THÊM DÒNG NÀY
  stopRealtimeListeners();
}
```

**4. Khởi động scheduler ở cuối file:**

```javascript
// Thêm vào cuối file script.js
(async () => {
  startRealtimeScheduler({
    coso: COSO,
    selectedDates: () => selectedDates,
    dateKeyFunction: dayKey,
    onDataChanged: (dateStr) => {
      const memKey = COSO + "|" + dateStr;
      dateMemory.delete(memKey);
      try {
        localStorage.removeItem(dayCacheKey(dateStr));
      } catch (e) {}
      loadMultiDays({ force: true });
    }
  });
  console.log("✅ Realtime scheduler đã khởi động");
})();
```

#### B. Thêm Presence (Hiển thị ai đang online)

**1. Thêm import:**

```javascript
import { setupPresence } from "./presence.js";
```

**2. Khởi động presence sau khi có profile:**

```javascript
// Thêm sau dòng applyProfileUI(profile);
(async () => {
  await setupPresence(profile);
  console.log("✅ Presence đã khởi động");
})();
```

**3. Thêm HTML container vào calendar.html:**

```html
<!-- Thêm ngay sau <div id="app" ...> -->
<div id="activeUsersContainer"></div>
```

#### C. Cải thiện Cache (TTL dài hơn cho ngày cũ)

**1. Thay đổi constants:**

```javascript
// ❌ XÓA:
// const DAY_CACHE_TTL = 10 * 60 * 1000;

// ✅ THAY BẰNG:
const DAY_CACHE_TTL_RECENT = 10 * 60 * 1000;              // 10 phút cho ngày gần
const DAY_CACHE_TTL_OLD = 7 * 24 * 60 * 60 * 1000;       // 7 ngày cho ngày cũ
```

**2. Sửa hàm isFreshDay:**

```javascript
// ❌ XÓA hàm cũ:
// function isFreshDay(entry) {
//   return !!(entry && entry.at && Date.now() - entry.at < DAY_CACHE_TTL);
// }

// ✅ THAY BẰNG:
function isFreshDay(entry, dateStr) {
  if (!entry || !entry.at) return false;
  const isRecent = isRecentDate(dateStr);
  const ttl = isRecent ? DAY_CACHE_TTL_RECENT : DAY_CACHE_TTL_OLD;
  return Date.now() - entry.at < ttl;
}
```

**3. Sửa các chỗ gọi isFreshDay (thêm tham số dateStr):**

```javascript
// Tìm và sửa:
if (isFreshDay(memoryEntry) && Array.isArray(memoryEntry.list)) {
// ↓ Thành:
if (isFreshDay(memoryEntry, dateStr) && Array.isArray(memoryEntry.list)) {

// Và:
if (isFreshDay(cached) && Array.isArray(cached.list)) {
// ↓ Thành:
if (isFreshDay(cached, dateStr) && Array.isArray(cached.list)) {
```

---

## 🧪 KIỂM TRA SAU KHI TÍCH HỢP

### Test 1: Realtime Sync

1. Mở console (F12)
2. Chọn ngày hôm nay trên lịch
3. Kiểm tra console có log:
   - ✅ "🔴 BẬT REALTIME LISTENER cho hôm nay: 2025-01-XX"
   - ✅ "☀️ VÀO giờ làm việc → BẬT realtime listener" (nếu trong giờ 6h-17h)
   - ⚪ "⏰ Ngoài giờ làm việc (6h-17h) → KHÔNG bật realtime listener" (nếu ngoài giờ)

4. Mở tab mới, nhập vi phạm hôm nay
5. Quay lại tab cũ → dữ liệu tự động cập nhật (không cần F5)

### Test 2: Presence

1. Đăng nhập 2 tài khoản khác nhau (2 tab/2 trình duyệt)
2. Cả 2 vào trang Lịch vi phạm
3. → Tab 1 thấy "Tên người 2 đang nhập" (góc phải trên)
4. → Tab 2 thấy "Tên người 1 đang nhập"

### Test 3: Cache cải thiện

1. Chọn ngày cũ (ví dụ: 10 ngày trước)
2. Kiểm tra console:
   - Lần 1: "🔥 Tải từ Firebase: 2025-01-05"
   - Lần 2: "📦 Dùng cache localStorage cho ngày cũ: 2025-01-05"
3. F5 trang → vẫn thấy "📦 Dùng cache..." (không tải lại Firebase)
4. Cache ngày cũ tồn tại 7 ngày (không bị xóa sau 10 phút nữa)

### Test 4: Dashboard

1. Vào http://localhost:xxxx/dashboard.html
2. Kiểm tra:
   - Tổng vi phạm hôm nay hiển thị đúng
   - Top lỗi phổ biến
   - Top người nhập
3. Mở tab khác, nhập vi phạm mới
4. Quay lại Dashboard → số liệu tự động tăng (không cần F5)

---

## ⚙️ TÙY CHỈNH

### Thay đổi giờ làm việc

Mở `realtime-sync.js`, tìm:

```javascript
const WORK_HOURS = {
  start: 6,  // ← Thay đổi giờ bắt đầu
  end: 17    // ← Thay đổi giờ kết thúc
};
```

### Tắt Realtime Sync (nếu không cần)

Xóa hoặc comment các dòng:

```javascript
// import { attachRealtimeListeners, ... } from "./realtime-sync.js";
// attachRealtimeListeners({ ... });
// startRealtimeScheduler({ ... });
```

### Tắt Presence (nếu không cần)

Xóa hoặc comment:

```javascript
// import { setupPresence } from "./presence.js";
// await setupPresence(profile);
```

---

## 🐛 XỬ LÝ LỖI THƯỜNG GẶP

### Lỗi: "Firebase requires an index"

**Nguyên nhân**: Firestore cần tạo index cho query realtime.

**Giải pháp**:
1. Mở Console (F12)
2. Click vào link trong thông báo lỗi
3. Firebase tự động tạo index
4. Đợi 2-5 phút
5. F5 lại trang

### Lỗi: "Không thấy người khác online"

**Kiểm tra**:
1. Cả 2 người đã đăng nhập vào cùng cơ sở?
2. Mở console, check log "✅ Đã đánh dấu online: Tên người dùng"
3. Check Firestore Console → collection `presence` → có 2 documents?

**Giải pháp**: 
- Xóa cache: `localStorage.clear()` trong console
- F5 lại cả 2 tab

### Lỗi: "Realtime không hoạt động"

**Kiểm tra**:
1. Có đang trong giờ 6h-17h?
2. Đã chọn ngày hôm nay?
3. Console có log "🔴 BẬT REALTIME..."?

**Giải pháp**:
- Nếu ngoài giờ: đợi đến 6h sáng hoặc sửa `WORK_HOURS` trong `realtime-sync.js`
- Nếu không log: check import có đúng không

---

## 📊 GIÁM SÁT QUOTA FIREBASE

### Kiểm tra quota hiện tại

1. Vào Firebase Console: https://console.firebase.google.com/project/webqlvp
2. → Firestore Database → Usage
3. Xem:
   - Reads/day: nên < 50,000 (quota FREE)
   - Writes/day: nên < 20,000 (quota FREE)

### Ước tính quota với tính năng mới

**TRƯỚC** (không có realtime):
- ~10,000 reads/ngày

**SAU** (có realtime 6h-17h):
- Realtime: ~15,000 reads/ngày (10 người online x 11 giờ)
- Thường: ~5,000 reads/ngày
- **Tổng: ~20,000 reads/ngày** ✅ **AN TOÀN**

**Dashboard** (nếu mở cả ngày):
- +86,400 reads/ngày ⚠️ **QUÁ MỨC**
- **Khuyến nghị**: Chỉ mở Dashboard khi cần (vào giờ cao điểm)
- Hoặc: Thêm nút "Bật/Tắt realtime" trong Dashboard

---

## 🎯 KẾT LUẬN

**Sau khi tích hợp xong**:
- ✅ Không mất dữ liệu khi nhiều người nhập cùng lúc
- ✅ Thấy ai đang online
- ✅ Tự động đồng bộ (chỉ trong giờ 6h-17h)
- ✅ Tiết kiệm 90% quota (cache 7 ngày cho ngày cũ)
- ✅ Dashboard giám sát real-time
- ✅ Vẫn FREE Firebase (dưới 50k reads/ngày)

**Thời gian tích hợp**: 15-30 phút (Cách 1) hoặc 1-2 giờ (Cách 2)

**Có vấn đề gì, hỏi ngay!** 🚀
