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
  if (!userId || !displayName || !coso) {
    console.warn("⚠️ Thiếu thông tin để đánh dấu online");
    return null;
  }

  myPresenceRef = doc(db, "presence", userId);
  presenceInfo = { userId, displayName, coso };

  try {
    await setDoc(myPresenceRef, {
      userId,
      displayName,
      coso,
      lastSeen: Date.now()
    });

    console.log("✅ Đã đánh dấu online:", displayName);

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
        const data = doc.data();
        
        // Chỉ tính online nếu lastSeen trong 5 phút
        if (now - data.lastSeen < ONLINE_WINDOW_MS) {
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
  if (!profile || !profile.uid || !profile.displayName || !profile.coso) {
    console.warn("⚠️ Profile không đầy đủ để setup presence");
    return;
  }

  // Đánh dấu online
  await markOnline(profile.uid, profile.displayName, profile.coso);

  // Lắng nghe người khác
  if (stopPresenceListener) stopPresenceListener();
  stopPresenceListener = listenOnlineUsers(profile.coso, profile.uid, (onlineUsers) => {
    console.log("👥 Người đang online:", onlineUsers.length);
    renderOnlineUsers("#activeUsersContainer", onlineUsers);
  });

  console.log("✅ Setup presence hoàn tất");
}
