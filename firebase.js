import { initializeApp } from
"https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";

import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

import { getAuth, GoogleAuthProvider } from
"https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";

import { FIREBASE_PROJECTS, getActiveCampus } from "./firebase-projects.js";

/* Mỗi cơ sở dùng một Firebase project riêng:
   - Chu Văn An: project mới (xem firebase-projects.js)
   - Mạc Cửu   : project webqlvp hiện tại
   Cơ sở được chọn ở login.html và lưu vào localStorage trước khi trang tải. */
export const FIREBASE_CAMPUS = getActiveCampus();
const firebaseConfig = FIREBASE_PROJECTS[FIREBASE_CAMPUS];

const app = initializeApp(firebaseConfig);

/*
 * BẬT CACHE IndexedDB (persistent local cache)
 * → F5 / chuyển trang: Firestore đọc lại từ ổ cứng trình duyệt, không tốn lượt đọc.
 * → persistentMultipleTabManager giúp nhiều tab dùng chung cache an toàn.
 * → Nếu trình duyệt chặn IndexedDB (chế độ riêng tư), tự quay về cache mặc định.
 */
let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (e) {
  console.warn("Không bật được cache IndexedDB, dùng Firestore mặc định.", e);
  db = getFirestore(app);
}

export { db, terminate, clearIndexedDbPersistence };
export const auth = getAuth(app);

/* Đăng nhập bằng Google */
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
