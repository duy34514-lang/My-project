// Tương tác nút thả tim (Heart)
document.querySelectorAll(".btn-heart").forEach((btn) => {
  btn.addEventListener("click", () => {
    const liked = btn.classList.toggle("liked");
    const icon = btn.querySelector(".bi");
    if (icon) {
      icon.classList.toggle("bi-suit-heart", !liked);
      icon.classList.toggle("bi-suit-heart-fill", liked);
    }
  });
});

// Tương tác nút Ứng tuyển nhanh & Lưu tin trên các card bài đăng
document.querySelectorAll(".btn-apply").forEach((btn) => {
  btn.addEventListener("click", () => {
    const applied = btn.classList.toggle("applied");
    btn.textContent = applied ? "Đã ứng tuyển" : "Ứng tuyển nhanh";
  });
});

document.querySelectorAll(".btn-save").forEach((btn) => {
  btn.addEventListener("click", () => {
    const saved = btn.classList.toggle("saved");
    const icon = btn.querySelector(".bi");
    const label = btn.querySelector(".save-label");
    if (icon) {
      icon.classList.toggle("bi-bookmark", !saved);
      icon.classList.toggle("bi-bookmark-fill", saved);
    }
    if (label) label.textContent = saved ? "Đã lưu" : "Lưu tin";
  });
});

document.querySelectorAll(".btn-call").forEach((btn) => {
  btn.addEventListener("click", () => {
    alert("Đang kết nối cuộc gọi tới nhà tuyển dụng...");
  });
});

// Chuyển trạng thái chọn liên hệ trong Trò chuyện nhanh
const chatItems = document.querySelectorAll(".chat-item");
chatItems.forEach((item) => {
  item.addEventListener("click", () => {
    chatItems.forEach((el) => el.classList.remove("active"));
    item.classList.add("active");
  });
});

// Chuyển mục đang chọn trên Sidebar
const sidebarLinks = document.querySelectorAll(".sidebar-link");
sidebarLinks.forEach((link) => {
  link.addEventListener("click", (e) => {
    e.preventDefault();
    sidebarLinks.forEach((el) => el.classList.remove("active"));
    link.classList.add("active");
  });
});

// Lọc nhanh bài đăng theo từ khóa tìm kiếm
const searchInput = document.getElementById("jobSearchInput");
if (searchInput) {
  searchInput.addEventListener("input", () => {
    const keyword = searchInput.value.trim().toLowerCase();
    document.querySelectorAll(".job-card").forEach((card) => {
      const match = card.textContent.toLowerCase().includes(keyword);
      card.style.display = match ? "flex" : "none";
    });
  });
}
