# ✅ CHECKLIST TÍCH HỢP - Đánh dấu từng bước

In ra file này, đánh dấu ✅ khi hoàn thành từng bước.

---

## 📋 TRƯỚC KHI BẮT ĐẦU

- [ ] Đã đọc `CAI-TIEN-2025.md` (tổng quan)
- [ ] Đã đọc `HUONG-DAN-TICH-HOP.md` (chi tiết)
- [ ] Đã backup toàn bộ thư mục `d:\Thietkeweb` ra nơi khác
- [ ] Git commit code hiện tại (nếu dùng Git)

---

## 🔧 BƯỚC 1: BACKUP & CHUẨN BỊ (5 phút)

- [ ] Backup file quan trọng:
  - [ ] `copy script.js script-backup-2025-01-10.js`
  - [ ] `copy calendar.html calendar-backup.html`
  - [ ] `copy index.html index-backup.html`

- [ ] Kiểm tra các file mới đã được tạo:
  - [ ] `presence.js` tồn tại
  - [ ] `realtime-sync.js` tồn tại
  - [ ] `script-improved.js` tồn tại
  - [ ] `dashboard.html` tồn tại
  - [ ] `dashboard.js` tồn tại

---

## 🔄 BƯỚC 2: THAY THẾ SCRIPT.JS (2 phút)

- [ ] Xóa `script.js` cũ:
  ```bash
  del script.js
  ```

- [ ] Đổi tên `script-improved.js` thành `script.js`:
  ```bash
  ren script-improved.js script.js
  ```

- [ ] Kiểm tra file `script.js` mới:
  - [ ] Có dòng `import { setupPresence } from "./presence.js"`
  - [ ] Có dòng `import { attachRealtimeListeners, ... } from "./realtime-sync.js"`
  - [ ] Có hàm `isFreshDay(entry, dateStr)` với 2 tham số

---

## 📝 BƯỚC 3: SỬA CALENDAR.HTML (1 phút)

- [ ] Mở `calendar.html`

- [ ] Tìm dòng:
  ```html
  <div id="app" class="hidden flex flex-col md:flex-row min-h-screen">
  ```

- [ ] Thêm ngay phía dưới:
  ```html
  <!-- Container hiển thị ai đang online -->
  <div id="activeUsersContainer"></div>
  ```

- [ ] Save file

---

## 🎨 BƯỚC 4: THÊM DASHBOARD VÀO MENU (5 phút - TÙY CHỌN)

### 4A. Thêm link vào sidebar

- [ ] Mở `index.html`

- [ ] Tìm phần sidebar (nút "Lịch vi phạm")

- [ ] Thêm nút Dashboard:
  ```html
  <a href="dashboard.html" class="btn-base btn-glass btn-dashboard" data-manager-only>
    <svg class="icon" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M64 64c0-17.7-14.3-32-32-32S0 46.3 0 64V400c0 44.2 35.8 80 80 80H480c17.7 0 32-14.3 32-32s-14.3-32-32-32H80c-8.8 0-16-7.2-16-16V64zm406.6 86.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L320 210.7l-57.4-57.4c-12.5-12.5-32.8-12.5-45.3 0l-112 112c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L240 221.3l57.4 57.4c12.5 12.5 32.8 12.5 45.3 0l128-128z"/>
    </svg>
    Dashboard
  </a>
  ```

- [ ] Save `index.html`

### 4B. Thêm CSS cho nút Dashboard

- [ ] Mở `style.css`

- [ ] Thêm vào cuối file:
  ```css
  .btn-dashboard {
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important;
  }
  .btn-dashboard:hover {
    filter: brightness(0.88);
  }
  ```

- [ ] Save `style.css`

---

## 🧪 BƯỚC 5: TEST CƠ BẢN (5 phút)

### 5A. Test trang Lịch vi phạm

- [ ] Mở trình duyệt
- [ ] Vào http://localhost:xxxx/calendar.html
- [ ] Mở Console (F12)
- [ ] Đăng nhập

**Kiểm tra Console có các log sau**:

- [ ] `✅ Đã đánh dấu online: [Tên bạn]`
- [ ] `✅ Setup presence hoàn tất`
- [ ] `✅ Realtime scheduler đã khởi động`

**Nếu trong giờ 6h-17h**:
- [ ] `☀️ VÀO giờ làm việc → BẬT realtime listener`

**Nếu ngoài giờ 6h-17h**:
- [ ] `🌙 Ngoài giờ làm việc (6h-17h) → KHÔNG bật realtime listener`

### 5B. Test chọn ngày

- [ ] Chọn ngày hôm nay trên lịch

**Kiểm tra Console có log**:
- [ ] `🔴 BẬT REALTIME LISTENER cho hôm nay: 2025-01-XX` (nếu trong giờ làm việc)

### 5C. Test cache

- [ ] Chọn 1 ngày cũ (ví dụ: 10 ngày trước)
- [ ] Kiểm tra Console:
  - [ ] Lần 1: `🔥 Tải từ Firebase: 2025-XX-XX`
  - [ ] F5 trang
  - [ ] Lần 2: `📦 Dùng cache localStorage cho ngày cũ: 2025-XX-XX`

---

## 👥 BƯỚC 6: TEST REALTIME & PRESENCE (10 phút)

### 6A. Chuẩn bị

- [ ] Mở 2 tab trình duyệt (hoặc 2 trình duyệt khác nhau)
- [ ] Đăng nhập 2 tài khoản khác nhau
- [ ] Cả 2 vào trang Lịch vi phạm

### 6B. Test Presence (ai đang online)

- [ ] Tab 1 thấy thông báo góc phải trên: "[Tên người 2] đang nhập"
- [ ] Tab 2 thấy thông báo: "[Tên người 1] đang nhập"
- [ ] Thông báo có màu xanh lá với chấm xanh nhấp nháy
- [ ] Đóng Tab 2 → Tab 1 thông báo biến mất (sau ~2 phút)

### 6C. Test Realtime Sync

**Chỉ test trong giờ 6h-17h**:

- [ ] Cả 2 tab đều chọn ngày hôm nay
- [ ] Tab 1: Xem danh sách vi phạm, đếm số lượng
- [ ] Tab 2: Vào trang nhập vi phạm, nhập 1 vi phạm mới
- [ ] Quay lại Tab 1 → Danh sách TỰ ĐỘNG cập nhật (không cần F5)
- [ ] Số lượng vi phạm tăng lên 1

**Nếu ngoài giờ 6h-17h**: Bỏ qua test này (realtime không hoạt động)

---

## 📊 BƯỚC 7: TEST DASHBOARD (5 phút - TÙY CHỌN)

- [ ] Vào http://localhost:xxxx/dashboard.html
- [ ] Đăng nhập (phải là Admin hoặc Manager)

**Kiểm tra Dashboard hiển thị**:

- [ ] 3 card: Tổng vi phạm / Buổi sáng / Buổi chiều
- [ ] Số liệu hiển thị đúng (so với Lịch vi phạm)
- [ ] "Cập nhật: HH:MM:SS" thay đổi mỗi giây
- [ ] Top 5 lỗi phổ biến (nếu có dữ liệu)
- [ ] Top 5 người nhập (nếu có dữ liệu)
- [ ] Thống kê theo khoa

**Test realtime Dashboard**:

- [ ] Mở tab mới, nhập vi phạm mới
- [ ] Quay lại Dashboard → số liệu tự động tăng (không cần F5)

---

## 🐛 BƯỚC 8: XỬ LÝ LỖI (Nếu có)

### Lỗi: "Firebase requires an index"

- [ ] Click vào link trong Console
- [ ] Đợi Firebase tạo index (2-5 phút)
- [ ] F5 lại trang
- [ ] Lỗi biến mất

### Lỗi: "Cannot find module './presence.js'"

- [ ] Kiểm tra file `presence.js` có trong thư mục `d:\Thietkeweb`
- [ ] Kiểm tra tên file đúng chính xác (không có space, không viết hoa sai)
- [ ] F5 lại trang

### Lỗi: "Không thấy người khác online"

- [ ] Mở Console cả 2 tab
- [ ] Kiểm tra có log "✅ Đã đánh dấu online" ở cả 2 không
- [ ] Kiểm tra cả 2 người cùng cơ sở (Chu Văn An / Mạc Cửu)
- [ ] Nếu vẫn không được: `localStorage.clear()` trong Console, F5 lại

### Lỗi: "Realtime không hoạt động"

- [ ] Kiểm tra giờ hiện tại: `new Date().getHours()` trong Console
- [ ] Nếu < 6 hoặc >= 17 → đang ngoài giờ làm việc (đúng là không hoạt động)
- [ ] Nếu trong giờ làm việc:
  - [ ] Kiểm tra Console có log "🔴 BẬT REALTIME..."
  - [ ] Kiểm tra đã chọn ngày hôm nay chưa

---

## ✅ BƯỚC 9: XÁC NHẬN HOÀN THÀNH

Đánh dấu tất cả các mục sau để xác nhận tích hợp thành công:

- [ ] ✅ Trang Lịch vi phạm hoạt động bình thường
- [ ] ✅ Thấy người khác online (khi có 2 người cùng vào)
- [ ] ✅ Realtime sync hoạt động (trong giờ 6h-17h)
- [ ] ✅ Cache ngày cũ hoạt động (không tải lại Firebase)
- [ ] ✅ Dashboard hiển thị đúng (nếu đã tích hợp)
- [ ] ✅ Không có lỗi trong Console

---

## 📈 BƯỚC 10: GIÁM SÁT (Sau 1 tuần)

- [ ] Vào Firebase Console → Firestore → Usage
- [ ] Kiểm tra:
  - [ ] Reads/day < 50,000 (quota FREE)
  - [ ] Writes/day < 20,000 (quota FREE)
- [ ] Nếu vượt quota:
  - [ ] Tắt Dashboard realtime (chỉ mở khi cần)
  - [ ] Tăng TTL cache lên 14 ngày
  - [ ] Giảm số lượng người dùng online cùng lúc

---

## 🎉 HOÀN TẤT!

**Chúc mừng!** Bạn đã tích hợp thành công các tính năng mới:

✅ Realtime Sync  
✅ Presence (ai đang online)  
✅ Cache cải tiến  
✅ Dashboard real-time  

**Web của bạn giờ đây**:
- Không mất dữ liệu
- Tiết kiệm 67% quota Firebase
- UX tốt hơn nhiều
- Vẫn FREE hoàn toàn

---

**Ghi chú thêm** (nếu có vấn đề):
```
[Viết vấn đề bạn gặp phải ở đây]






```

**Ngày hoàn thành**: _____ / _____ / 2025  
**Người thực hiện**: _____________________  
**Thời gian tích hợp**: ______ phút
