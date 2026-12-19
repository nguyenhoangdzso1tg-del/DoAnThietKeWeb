# 🎯 LOGIC MỚI - Trang Danh sách vi phạm

> **Cập nhật:** Các nút "Xuất tháng / Xóa tháng / Thao tác / Xóa nhiều" đã bỏ icon (chỉ còn chữ).
> "Xuất Excel (đang lọc)", "Xuất buổi sáng", "Xuất buổi chiều" giờ xuất đúng theo **tất cả bộ lọc đang áp dụng**
> (khoảng ngày + lớp + loại vi phạm), không chỉ lọc theo ngày.

## 📐 **CẤU TRÚC UI:**

### **Hàng 1: Lọc theo ngày (Chính)**
```
[📅 Chọn ngày] [Lọc] [Tất cả] | [Hôm nay] [Tuần này] [Tháng này]
```
**Mục đích:** Lọc vi phạm theo ngày/khoảng ngày

---

### **Hàng 2: Lọc chi tiết (Kết hợp)**
```
[Lọp theo lớp ▾] [Lọc theo vi phạm ▾] [📌 Đang lọc kết hợp]
```
**Mục đích:** Lọc THÊM theo lớp + loại vi phạm

**❗ QUAN TRỌNG:** Các filter này **LÀM VIỆC CÙNG NHAU**

#### **Ví dụ cách hoạt động:**

**Tình huống 1: Lọc đơn giản**
- Chọn ngày: `10/01/2026`
- Lọp: `(Tất cả)`
- Vi phạm: `(Tất cả)`
- **Kết quả:** Hiện TẤT CẢ vi phạm ngày 10/01

**Tình huống 2: Lọc kết hợp - Theo lớp**
- Chọn ngày: `10/01/2026`
- Lớp: `CNTT1`
- Vi phạm: `(Tất cả)`
- **Kết quả:** Chỉ hiện vi phạm của lớp CNTT1 ngày 10/01

**Tình huống 3: Lọc kết hợp - Theo vi phạm**
- Chọn ngày: `10/01/2026`
- Lớp: `(Tất cả)`
- Vi phạm: `Đi trễ`
- **Kết quả:** Chỉ hiện vi phạm "Đi trễ" ngày 10/01

**Tình huống 4: Lọc kết hợp - Cả 2**
- Chọn ngày: `10/01/2026`
- Lớp: `CNTT1`
- Vi phạm: `Đi trễ`
- **Kết quả:** Chỉ hiện vi phạm "Đi trễ" của lớp CNTT1 ngày 10/01

---

### **Hàng 3: Thao tác Admin**
```
[📅 Chọn tháng] [📊 Xuất tháng] [🗑️ Xóa tháng] [Thao tác ▾]
```

**Chỉ Admin thấy hàng này!**

#### **Nhóm bên trái: Thao tác tháng**
- `[Chọn tháng]` - Chọn tháng để xuất/xóa (VD: 2026-10)
- `[📊 Xuất tháng]` - Xuất **TOÀN BỘ** vi phạm trong tháng
- `[🗑️ Xóa tháng]` - Xóa toàn bộ vi phạm trong tháng (có cảnh báo)

#### **Menu "Thao tác":**

**Hiện khi đã lọc 1 ngày:**
- `[📄 Xuất Excel (đang lọc)]` - Xuất vi phạm theo filter hiện tại
  - Nếu lọc: Ngày 10/01 + Lớp CNTT1 → Xuất chỉ CNTT1 ngày 10/01
  - Nếu lọc: Ngày 10/01 + Vi phạm "Đi trễ" → Xuất chỉ "Đi trễ" ngày 10/01
- `[🌅 Xuất buổi sáng]` - Xuất buổi sáng (theo filter)
- `[🌆 Xuất buổi chiều]` - Xuất buổi chiều (theo filter)

**Luôn hiện (Admin/Quản lí):**
- `[🗑️ Xóa nhiều]` - Chọn nhiều dòng để xóa

---

### **Hàng 4: Chế độ chọn nhiều**
```
[☑️ Chọn tất cả] [🗑️ Xóa đã chọn (5)] [❌ Hủy]
```
**Chỉ hiện khi bấm "Xóa nhiều"**

---

## 🎓 **HƯỚNG DẪN SỬ DỤNG:**

### **Case 1: Xem vi phạm 1 ngày**
1. Chọn ngày (VD: 10/01/2026)
2. Bấm [Lọc]
3. Thấy tất cả vi phạm ngày đó

### **Case 2: Xem vi phạm 1 lớp trong 1 ngày**
1. Chọn ngày (VD: 10/01/2026)
2. Bấm [Lọc]
3. Chọn lớp: `CNTT1`
4. Thấy chỉ vi phạm của CNTT1 ngày đó

### **Case 3: Xem 1 loại vi phạm trong 1 ngày**
1. Chọn ngày (VD: 10/01/2026)
2. Bấm [Lọc]
3. Chọn vi phạm: `Đi trễ`
4. Thấy chỉ vi phạm "Đi trễ" ngày đó

### **Case 4: Xuất Excel 1 ngày**
1. Lọc theo ngày (theo Case 1-3)
2. Bấm [Thao tác ▾]
3. Chọn:
   - [📄 Xuất Excel] - Xuất tất cả đã lọc
   - [🌅 Xuất buổi sáng] - Chỉ buổi sáng
   - [🌆 Xuất buổi chiều] - Chỉ buổi chiều

### **Case 5: Xuất Excel cả tháng**
1. **KHÔNG CẦN** lọc ngày
2. Chọn tháng: `2026-10`
3. Bấm [📊 Xuất tháng]
4. File Excel có **TOÀN BỘ** vi phạm tháng 10

### **Case 6: Xóa cả tháng**
1. **LƯU Ý:** Hãy xuất Excel trước!
2. Chọn tháng: `2026-10`
3. Bấm [🗑️ Xóa tháng]
4. Xác nhận 2 lần:
   - Lần 1: "Đã xuất Excel chưa?"
   - Lần 2: "Xóa X vi phạm?"

### **Case 7: Xóa nhiều dòng**
1. Lọc theo ngày/lớp/vi phạm
2. Bấm [Thao tác ▾] → [🗑️ Xóa nhiều]
3. Tick chọn các dòng cần xóa
4. Bấm [🗑️ Xóa đã chọn (X)]

---

## ✅ **LỢI ÍCH CỦA LOGIC MỚI:**

1. ✅ **Lọc kết hợp linh hoạt** - Ngày + Lớp + Vi phạm cùng lúc
2. ✅ **Xuất Excel chính xác** - Xuất đúng những gì đang lọc
3. ✅ **UI gọn gàng** - Mọi thứ có vị trí logic
4. ✅ **Dễ sử dụng** - Người dùng biết chọn gì, kết quả ra sao

---

## 🚨 **LƯU Ý:**

### **Filter Lớp + Vi phạm:**
- **CHỈ làm việc** khi đã lọc theo ngày
- Nếu chưa lọc ngày → Hiện tất cả dữ liệu → Filter không có ý nghĩa

### **Xuất Excel:**
- **Xuất tháng** ≠ **Xuất ngày**
- Xuất tháng: Toàn bộ tháng (không quan tâm filter)
- Xuất ngày: Theo filter đang lọc

### **Xóa tháng:**
- ⚠️ Luôn xuất Excel trước khi xóa!
- Có 2 lớp cảnh báo

---

Tạo ngày: 2025-01-16
