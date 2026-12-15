import { useRef } from "react";

export default function JobComposer({ onCreateClick, onMediaSelected }) {
  const imageInputRef = useRef(null);
  const videoInputRef = useRef(null);

  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = "";
    if (selected.length > 0 && onMediaSelected) {
      onMediaSelected(selected);
    }
  };

  return (
    <section className="composer-card">
      <button
        type="button"
        className="plus-circle-btn"
        aria-label="Tạo mới"
        onClick={onCreateClick}
      >
        <i className="bi bi-plus-lg"></i>
      </button>

      <button
        type="button"
        className="composer-trigger"
        onClick={onCreateClick}
      >
        Đăng tin tuyển việc làm
      </button>

      <div className="composer-media">
        <button
          type="button"
          className="media-btn"
          aria-label="Thêm ảnh"
          onClick={() => imageInputRef.current?.click()}
        >
          <i className="bi bi-image"></i>
        </button>
        <button
          type="button"
          className="media-btn"
          aria-label="Thêm video"
          onClick={() => videoInputRef.current?.click()}
        >
          <i className="bi bi-play-btn"></i>
        </button>
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={handleFileChange}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4"
        multiple
        hidden
        onChange={handleFileChange}
      />
    </section>
  );
}
