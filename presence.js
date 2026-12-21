/* =========================================================
   PRESENCE - Hiển thị ai đang online/nhập liệu
   Giống Google Docs, tránh xung đột dữ liệu
   ========================================================= */

import { db } from "./firebase.js";
import {
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  collection,
  query,
  where
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

let heartbeatInterval = null;
let visibilityHandler = null;
let stopPresenceListener = null;
let myPresenceRef = null;
let presenceInfo = null;
let unloadBound = false;

const HEARTBEAT_MS = 120000;       // 2 phút/lần (tiết kiệm lượt ghi Firestore)
const ONLINE_WINDOW_MS = 300000;   // coi là online nếu cập nhật trong 5 phút

function onBeforeUnload() {
  cleanupPresence();
}

function pushPresence(merge) {
  if (!myPresenceRef || !presenceInfo) return;
  if (document.hidden) return; // tab đang ẩn: không ghi
  const data = {
    userId: presenceInfo.userId,
    displayName: presenceInfo.displayName,
    coso: presenceInfo.coso,
    lastSeen: Date.now()
  };
  setDoc(myPresenceRef, data, merge ? { merge: true } : undefined).catch((e) => {
    console.warn("⚠️ Lỗi heartbeat:", e);
  });
}

/* ===== ĐÁNH DẤU ĐANG ONLINE ===== */
export async function markOnline(userId, displayName, coso) {
  const uid = String(userId || "").trim();
  const name = String(displayName || "").trim().slice(0, 60);
  const campus = String(coso || "").trim();
  if (!uid || !name || !campus) {
    console.warn("⚠️ Thiếu thông tin để đánh dấu online");
    return null;
  }

  myPresenceRef = doc(db, "presence", uid);
  presenceInfo = { userId: uid, displayName: name, coso: campus };

  try {
    await setDoc(myPresenceRef, {
      userId: uid,
      displayName: name,
      coso: campus,
      lastSeen: Date.now()
    });

    console.log("✅ Đã đánh dấu online:", name);

    if (heartbeatInterval) clearInterval(heartbeatInterval);
    heartbeatInterval = setInterval(() => pushPresence(true), HEARTBEAT_MS);

    if (!visibilityHandler) {
      visibilityHandler = () => {
        if (!document.hidden) pushPresence(true);
      };
      document.addEventListener("visibilitychange", visibilityHandler);
    }

    // Xóa khi đóng tab (chỉ gắn 1 lần, tránh chồng listener mỗi lần gọi lại)
    if (!unloadBound) {
      window.addEventListener("beforeunload", onBeforeUnload);
      unloadBound = true;
    }

    return () => cleanupPresence();
  } catch (e) {
    console.error("❌ Lỗi đánh dấu online:", e);
    return null;
  }
}

/* ===== DỌN DẸP PRESENCE ===== */
function cleanupPresence() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }

  if (visibilityHandler) {
    document.removeEventListener("visibilitychange", visibilityHandler);
    visibilityHandler = null;
  }

  presenceInfo = null;

  if (unloadBound) {
    window.removeEventListener("beforeunload", onBeforeUnload);
    unloadBound = false;
  }

  if (myPresenceRef) {
    const ref = myPresenceRef;
    myPresenceRef = null;
    deleteDoc(ref).catch(() => {});
  }
}

/* ===== XÁC ĐỊNH DANH TÍNH TỪ PROFILE ===== */
function resolveProfileIdentity(profile) {
  const userId = String((profile && (profile.id || profile.uid)) || "").trim();
  const coso = String((profile && profile.coso) || "").trim();
  const rawName = String(
    (profile && (profile.displayName || profile.email)) || "Người dùng"
  ).trim();
  return { userId, coso, displayName: (rawName || "Người dùng").slice(0, 60) };
}

/* ===== ĐÁNH DẤU ONLINE TỪ PROFILE (trang không cần badge) ===== */
export async function markProfileOnline(profile) {
  const { userId, displayName, coso } = resolveProfileIdentity(profile);
  if (!userId || !coso) {
    console.warn("⚠️ Profile thiếu uid hoặc cơ sở để đánh dấu online");
    return null;
  }
  return markOnline(userId, displayName, coso);
}

/* ===== KIỂM TRA MỘT LASTSEEN CÒN ONLINE KHÔNG ===== */
export function isPresenceOnline(lastSeen, now = Date.now()) {
  const ts = Number(lastSeen) || 0;
  return ts > 0 && now - ts < ONLINE_WINDOW_MS;
}

/* ===== LẮNG NGHE PRESENCE (tất cả, gồm cả chính mình, kèm lastSeen) ===== */
export function listenPresence(coso, callback) {
  const campus = String(coso || "").trim();
  if (!campus) {
    console.warn("⚠️ Thiếu coso để lắng nghe presence");
    return null;
  }

  const q = query(
    collection(db, "presence"),
    where("coso", "==", campus)
  );

  const unsub = onSnapshot(q,
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const userId = String(data.userId || docSnap.id || "").trim();
        if (!userId) return;
        list.push({
          userId,
          displayName: data.displayName || "",
          coso: data.coso || campus,
          lastSeen: Number(data.lastSeen) || 0
        });
      });
      if (callback) callback(list);
    },
    (error) => {
      console.warn("❌ Lỗi lắng nghe presence:", error);
    }
  );

  return () => {
    unsub();
  };
}

/* ===== LẮNG NGHE AI ĐANG ONLINE ===== */
export function listenOnlineUsers(coso, currentUserId, callback) {
  if (!coso) {
    console.warn("⚠️ Thiếu coso để lắng nghe online users");
    return null;
  }

  const q = query(
    collection(db, "presence"),
    where("coso", "==", coso)
  );

  const unsub = onSnapshot(q, 
    (snapshot) => {
      const now = Date.now();
      const onlineUsers = [];

      snapshot.forEach(doc => {
        const data = doc.data() || {};

        // Chỉ tính online nếu lastSeen trong 5 phút
        if (isPresenceOnline(data.lastSeen, now)) {
          // Không tính chính mình
          if (data.userId !== currentUserId) {
            onlineUsers.push({
              userId: data.userId,
              displayName: data.displayName,
              lastSeen: data.lastSeen
            });
          }
        }
      });

      if (callback) {
        callback(onlineUsers);
      }
    },
    (error) => {
      console.warn("❌ Lỗi lắng nghe online users:", error);
    }
  );

  return () => {
    unsub();
  };
}

/* ===== HIỂN THỊ BADGE "AI ĐANG NHẬP" ===== */
export function renderOnlineUsers(containerSelector, onlineUsers) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  if (onlineUsers.length === 0) {
    container.innerHTML = "";
    container.style.display = "none";
    return;
  }

  const names = onlineUsers.map(u => u.displayName).join(", ");

  container.style.display = "flex";
  container.setAttribute("role", "status");
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "online-pulse");
  svg.setAttribute("width", "10");
  svg.setAttribute("height", "10");
  svg.setAttribute("viewBox", "0 0 10 10");
  svg.setAttribute("aria-hidden", "true");
  const circle = document.createElementNS(svgNS, "circle");
  circle.setAttribute("cx", "5");
  circle.setAttribute("cy", "5");
  circle.setAttribute("r", "5");
  circle.setAttribute("fill", "#22c55e");
  svg.appendChild(circle);

  const span = document.createElement("span");
  span.textContent = names + " đang nhập";

  container.replaceChildren(svg, span);
}

/* ===== THÊM CSS CHO BADGE ===== */
const style = document.createElement("style");
style.textContent = `
#activeUsersContainer {
  position: fixed;
  top: 70px;
  right: 20px;
  background: rgba(34, 197, 94, 0.1);
  border: 1px solid #22c55e;
  border-radius: 20px;
  padding: 8px 14px;
  display: none;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #15803d;
  z-index: 999;
  animation: slideInRight 0.3s ease;
  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.2);
}

@keyframes slideInRight {
  from { 
    transform: translateX(100%); 
    opacity: 0; 
  }
  to { 
    transform: translateX(0); 
    opacity: 1; 
  }
}

.online-pulse {
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { 
    opacity: 1; 
    transform: scale(1);
  }
  50% { 
    opacity: 0.6; 
    transform: scale(1.1);
  }
}

/* Dark mode */
html[data-theme="dark"] #activeUsersContainer {
  background: rgba(34, 197, 94, 0.15);
  border-color: #16a34a;
  color: #86efac;
}

/* Mobile */
@media (max-width: 768px) {
  #activeUsersContainer {
    top: auto;
    bottom: 80px;
    right: 10px;
    left: 10px;
    max-width: calc(100vw - 20px);
    justify-content: center;
    font-size: 12px;
    padding: 6px 12px;
  }
}
`;

if (!document.getElementById("presence-styles")) {
  style.id = "presence-styles";
  document.head.appendChild(style);
}

/* ===== EXPORT HELPER: SETUP TOÀN BỘ ===== */
export async function setupPresence(profile) {
  const { userId, displayName, coso } = resolveProfileIdentity(profile);
  if (!userId || !coso) {
    console.warn("⚠️ Profile không đầy đủ để setup presence");
    return;
  }

  // Đánh dấu online
  await markOnline(userId, displayName, coso);

  // Lắng nghe người khác
  if (stopPresenceListener) stopPresenceListener();
  stopPresenceListener = listenOnlineUsers(coso, userId, (onlineUsers) => {
    console.log("👥 Người đang online:", onlineUsers.length);
    renderOnlineUsers("#activeUsersContainer", onlineUsers);
  });

  console.log("✅ Setup presence hoàn tất");
}
