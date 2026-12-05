export default function JobComposer({ onCreateClick }) {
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
          onClick={onCreateClick}
        >
          <i className="bi bi-image"></i>
        </button>
        <button
          type="button"
          className="media-btn"
          aria-label="Thêm video"
          onClick={onCreateClick}
        >
          <i className="bi bi-play-btn"></i>
        </button>
      </div>
    </section>
  );
}
