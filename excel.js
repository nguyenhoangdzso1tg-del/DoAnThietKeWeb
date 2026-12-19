/* Nạp SheetJS chỉ khi người dùng bấm Xuất Excel (không chặn lúc mở trang). */
let xlsxPromise = null;

export function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);

  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
      script.integrity = "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw";
      script.crossOrigin = "anonymous";
      script.async = true;
      script.onload = () => {
        if (window.XLSX) resolve(window.XLSX);
        else reject(new Error("Không tải được thư viện Excel."));
      };
      script.onerror = () => {
        xlsxPromise = null;
        reject(new Error("Không tải được thư viện Excel. Kiểm tra mạng rồi thử lại."));
      };
      document.head.appendChild(script);
    });
  }

  return xlsxPromise;
}
