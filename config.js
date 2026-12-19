/* Cấu hình dùng chung: tên cơ sở + khoa trực thuộc.
   Chỉ sửa ở đây khi thêm/sửa khoa; các trang cùng đọc window.APP_CONFIG. */
(function () {
  var COSOS = {
    "Chu Văn An": ["KINH TẾ - NÔNG NGHIỆP", "CÔNG NGHỆ THÔNG TIN"],
    "Mạc Cửu": ["CƠ KHÍ - XÂY DỰNG", "ĐIỆN - ĐIỆN TỬ", "DU LỊCH - NGOẠI NGỮ"]
  };
  var COSO_CVA = "Chu Văn An";
  var COSO_MC = "Mạc Cửu";

  function normalize(value) {
    return String(value || "").trim().toUpperCase();
  }

  window.APP_CONFIG = {
    COSOS: COSOS,
    COSO_CVA: COSO_CVA,
    COSO_MC: COSO_MC,
    COSO_NAMES: Object.keys(COSOS),

    // Trả về danh sách khoa của một cơ sở (mặc định CVA nếu tên lạ).
    khoaOf: function (coso) {
      return (COSOS[coso] || COSOS[COSO_CVA]).slice();
    },

    // Tìm cơ sở theo tên khoa, không phụ thuộc hoa/thường hay khoảng trắng.
    cosoByKhoa: function (khoa) {
      var key = normalize(khoa);
      for (var name in COSOS) {
        if (!Object.prototype.hasOwnProperty.call(COSOS, name)) continue;
        var list = COSOS[name];
        for (var i = 0; i < list.length; i++) {
          if (normalize(list[i]) === key) return name;
        }
      }
      return null;
    }
  };
})();
