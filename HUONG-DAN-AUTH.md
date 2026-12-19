# Hướng dẫn đăng nhập (Google / Khách) + phân quyền

Tài liệu này hướng dẫn cấu hình Firebase cho hệ thống quản lý vi phạm: đăng nhập bằng Google (cần duyệt) hoặc vào nhanh bằng **tài khoản Khách** (chỉ cần tên).

---

## 1. Bật đăng nhập Google

1. Mở [Firebase Console](https://console.firebase.google.com/) → chọn project **webqlvp**.
2. Vào **Authentication** → tab **Sign-in method**.
3. Bấm **Add new provider** (hoặc **Get started** nếu chưa bật Authentication).
4. Chọn **Google** → bật **Enable**.
5. Chọn email hỗ trợ (Project support email) → **Save**.

## 1b. Bật Email/Password (cho tài khoản Khách)

1. Vẫn tại **Authentication** → **Sign-in method**.
2. Chọn **Email/Password** → bật **Enable** → **Save**.
   (Không cần bật Anonymous; nếu đã bật thì có thể tắt đi.)
3. Phải **Publish lại `firestore.rules`** (xem mục 4) sau khi cập nhật file rules.

Khi bật, nút **“Vào nhanh bằng tài khoản Khách”** chỉ cần nhập tên:
không cần Gmail, không cần admin duyệt, chức vụ `Người dùng`, cơ sở mặc định `Chu Văn An`.

- Ứng dụng tự tạo email ảo dạng `g_xxxxxxxxxxxxxxxx@guest.local` từ hash UTF-8 của tên và dùng một mật khẩu chung có trong `auth.js`.
- **Cùng một tên → cùng email → cùng uid**, nên dù vào lại trên thiết bị khác vẫn là một tài khoản, không bị tạo mới.
- Mỗi khi có tài khoản Khách, tên của nó được ghi vào collection `guestAccounts` và hiện thành nút bấm ngay trên trang đăng nhập để vào nhanh. Collection này cho phép mọi người đọc (để hiện nút); chỉ admin hoặc chính uid đó được xoá.

## 2. Thêm tên miền được phép

Vào **Authentication** → **Settings** → **Authorized domains**, thêm các tên miền sẽ chạy ứng dụng:

- `localhost` (khi chạy Live Server)
- `webqlvp.firebaseapp.com`
- `webqlvp.web.app`
- Tên miền riêng (nếu có)

Nếu thiếu, đăng nhập sẽ báo lỗi `auth/unauthorized-domain`.

## 3. Tạo Admin đầu tiên (bắt buộc làm 1 lần)

Vì mọi tài khoản mới đều ở trạng thái **chờ duyệt**, cần tạo Admin đầu tiên trực tiếp trong Firestore:

1. Mở ứng dụng → bấm **Đăng nhập bằng Google** bằng tài khoản sẽ làm Admin.
2. Màn hình sẽ hiện “Chờ admin duyệt”. Lúc này hồ sơ `users/{uid}` đã được tạo.
3. Vào **Firestore Database** → collection **users** → mở document có email của bạn.
4. Sửa các trường:

   | Trường | Giá trị |
   |---|---|
   | `role` | `admin` |
   | `approved` | `true` |
   | `rejected` | `false` |
   | `coso` | `Chu Văn An` hoặc `Mạc Cửu` |

5. Quay lại ứng dụng, bấm **Kiểm tra lại** (hoặc tải lại trang).
6. Từ đây bạn vào được **Quản trị người dùng** (`admin.html`) để duyệt những người khác.

> Mẹo: nếu không thấy document, kiểm tra đã đăng nhập đúng project và đúng collection `users`.

## 4. Publish Firestore Rules

1. Mở file `firestore.rules` trong thư mục dự án.
2. Vào **Firestore Database** → tab **Rules**.
3. Dán toàn bộ nội dung file, bấm **Publish**.

Quy tắc này đảm bảo:

- Chỉ người đã đăng nhập **và được duyệt** mới đọc/ghi dữ liệu.
- Người dùng chỉ thấy dữ liệu đúng **cơ sở** được gán.
- Chỉ `admin` / `quản lí` mới xoá **vi phạm** và quản lý sinh viên.
- Chỉ `admin` mới duyệt tài khoản, đổi vai trò, đổi cơ sở.
- Người dùng chỉ được tự sửa tên, avatar và giao diện sáng/tối.
- Tài khoản **Khách** (email ảo `g_...@guest.local`) được tạo sẵn `approved: true`, `role: "user"`, `coso: "Chu Văn An"`; nếu admin xoá thì uid đó bị ghi vào `blockedUsers` và tên bị xoá khỏi `guestAccounts`.

## 5. Duyệt người dùng mới

1. Người mới đăng nhập bằng Google → hồ sơ tự tạo với `role: "user"`, `approved: false`.
2. Admin mở trang **Quản trị người dùng** (`admin.html`):
   - Bấm **Duyệt**.
   - Chọn **Cơ sở** (Chu Văn An / Mạc Cửu).
   - Chọn **Vai trò**: `Người dùng`, `Quản lí`, hoặc `Admin`.
3. Người dùng bấm **Kiểm tra lại** để vào hệ thống.

Có thể sửa trực tiếp các trường trên trong Firestore Console nếu muốn.

## 6. Quyền hạn từng vai trò

| Vai trò | Quyền |
|---|---|
| `admin` | Toàn quyền; duyệt người dùng; đổi vai trò/cơ sở; xoá dữ liệu; quản lý sinh viên |
| `manager` | Nhập và xem dữ liệu; xoá vi phạm trong danh sách; quản lý sinh viên |
| `user` | Nhập và xem dữ liệu; không thấy nút xoá trong danh sách |

## 7. Hồ sơ, avatar và giao diện

- Bấm **avatar** ở góc màn hình (hoặc nút **Hồ sơ**) để mở `profile.html`.
- Có thể:
  - Đổi ảnh đại diện (ảnh được nén nhỏ và lưu vào Firestore, **không cần Firebase Storage**).
  - Đổi tên hiển thị.
  - Chọn giao diện **Sáng / Tối**.
  - Đăng xuất.
- Giao diện được lưu ở `localStorage.theme` và đồng bộ vào `users/{uid}.theme`.

## 8. Xử lý sự cố thường gặp

| Lỗi / hiện tượng | Cách xử lý |
|---|---|
| `auth/operation-not-allowed` | Chưa bật provider tương ứng (Google hoặc **Email/Password**) trong Authentication → Sign-in method |
| `auth/unauthorized-domain` | Thêm tên miền vào Authorized domains |
| `Missing or insufficient permissions` | Chưa Publish `firestore.rules`, hoặc tài khoản chưa được duyệt / chưa gán cơ sở |
| Đã duyệt nhưng vẫn bị chặn | Kiểm tra `approved: true` và `coso` đã có giá trị; bấm Kiểm tra lại / tải lại trang |
| Trang cũ vẫn hiện giao diện cũ | Service Worker đang cache. Mở DevTools → Application → Service Workers → **Unregister**, rồi tải lại (Ctrl + F5) |
| Không vào được `admin.html` | Tài khoản phải có `role: "admin"` và `approved: true` |

## 9. Kiểm tra nhanh sau khi cấu hình

- [ ] Đăng nhập Google thành công.
- [ ] Bật **Email/Password** và Publish `firestore.rules` mới.
- [ ] Vào nhanh bằng tài khoản Khách: nhập tên → vào được trang chính, không hiện chờ duyệt.
- [ ] Nhập lại đúng tên đó (hoặc bấm nút tên trong danh sách) → vẫn là một tài khoản, không tạo mới.
- [ ] Tên khách hiện thành nút bấm trên trang đăng nhập.
- [ ] Tài khoản Khách hiện trong **Quản trị người dùng** với tag “Khách”, vai trò “Người dùng”, cơ sở “Chu Văn An” và nút **Xoá** hoạt động.
- [ ] Tài khoản Google mới hiện màn hình “Chờ admin duyệt”.
- [ ] Admin duyệt + gán cơ sở → người dùng vào được trang chính.
- [ ] `user` không thấy nút xoá trong Danh sách vi phạm.
- [ ] `manager` xoá được vi phạm.
- [ ] `admin` vào được Quản trị người dùng.
- [ ] Đổi avatar, đổi sáng/tối, đăng xuất hoạt động.
- [ ] Không còn ô nhập mật khẩu admin cũ ở bất kỳ trang nào.
