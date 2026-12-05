export default function JobCard({ job, onToggle }) {
  return (
    <article className="job-card">
      <div className="job-author">
        <div className={`avatar ${job.avatarClass || "shirt-white"}`}></div>
        <div>
          <div className="author-name-row">
            <span className="author-name">{job.authorName}</span>
            <span className="badge-employer">{job.authorRole}</span>
          </div>
          <div className="author-sub">{job.authorTitle}</div>
        </div>
      </div>

      <h2 className="job-title">{job.title}</h2>

      <ul className="job-details">
        <li>
          <i className="bi bi-geo-alt"></i>
          <span>{job.location}</span>
        </li>
        <li>
          <i className="bi bi-clock"></i>
          <span>{job.time}</span>
        </li>
        <li>
          <i className="bi bi-cash-coin"></i>
          <span>{job.salary}</span>
        </li>
        <li>
          <i className="bi bi-chat-square"></i>
          <span>Ghi chú: {job.note || "--"}</span>
        </li>
      </ul>

      <div className="job-actions">
        <div className="react-group">
          <button
            type="button"
            className={`react btn-heart ${job.liked ? "liked" : ""}`}
            aria-label="Yêu thích"
            onClick={() => onToggle(job.id, "liked")}
          >
            <i
              className={`bi ${job.liked ? "bi-suit-heart-fill" : "bi-suit-heart"}`}
            ></i>
          </button>
          <button
            type="button"
            className="react btn-comment"
            aria-label="Bình luận"
          >
            <i className="bi bi-chat"></i>
          </button>
        </div>

        <div className="job-actions-left">
          <button
            type="button"
            className={`btn-apply ${job.applied ? "applied" : ""}`}
            onClick={() => onToggle(job.id, "applied")}
          >
            {job.applied ? "Đã ứng tuyển" : "Ứng tuyển nhanh"}
          </button>

          <button
            type="button"
            className={`btn-save ${job.saved ? "saved" : ""}`}
            onClick={() => onToggle(job.id, "saved")}
          >
            <i
              className={`bi ${job.saved ? "bi-bookmark-fill" : "bi-bookmark"}`}
            ></i>
            <span className="save-label">{job.saved ? "Đã lưu" : "Lưu tin"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
