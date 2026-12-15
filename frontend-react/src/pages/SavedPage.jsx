import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import CreatePostModal from "../components/CreatePostModal.jsx";
import JobCard from "../components/JobCard.jsx";
import JobRequestModal from "../components/JobRequestModal.jsx";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, parseApiError } from "../lib/api.js";

const AVATAR_STYLES = ["shirt-white", "shirt-blue", "shirt-orange", "shirt-dark"];

function enrichSavedPost(post) {
  return {
    ...post,
    avatarClass: AVATAR_STYLES[post.id % AVATAR_STYLES.length],
    applied: false,
  };
}

export default function SavedPage() {
  const { keyword = "" } = useOutletContext() || {};
  const { user } = useAuth();
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [editingPost, setEditingPost] = useState(null);
  const [requestModalJob, setRequestModalJob] = useState(null);
  const pendingOpsRef = useRef(new Set());

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch("/api/posts/saved");
        if (!res.ok) {
          throw new Error(await parseApiError(res, "Không tải được danh sách đã lưu"));
        }
        const data = await res.json();
        if (active) {
          setJobs(data.map(enrichSavedPost));
          setErrorMsg("");
        }
      } catch (err) {
        if (active) setErrorMsg(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const handleReactionToggle = async (postId) => {
    const opKey = `react-${postId}`;
    if (pendingOpsRef.current.has(opKey)) return;

    const current = jobs.find((j) => j.id === postId);
    if (!current) return;

    const wasLiked = Boolean(current.my_reaction);
    const prevCount = current.reaction_count || 0;
    const prevReaction = current.my_reaction || null;

    pendingOpsRef.current.add(opKey);
    setJobs((prev) =>
      prev.map((j) =>
        j.id === postId
          ? {
              ...j,
              my_reaction: wasLiked ? null : "love",
              reaction_count: wasLiked ? Math.max(prevCount - 1, 0) : prevCount + 1,
            }
          : j,
      ),
    );

    try {
      const res = await apiFetch(`/api/posts/${postId}/reaction`, {
        method: "POST",
        body: JSON.stringify({ emoji_type: "love" }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không cập nhật được cảm xúc"));
      }
      const data = await res.json();
      setJobs((prev) =>
        prev.map((j) =>
          j.id === postId
            ? {
                ...j,
                my_reaction: data.my_reaction,
                reaction_count: data.reaction_count,
              }
            : j,
        ),
      );
    } catch {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === postId
            ? { ...j, my_reaction: prevReaction, reaction_count: prevCount }
            : j,
        ),
      );
    } finally {
      pendingOpsRef.current.delete(opKey);
    }
  };

  const handleSaveToggle = async (postId) => {
    const opKey = `save-${postId}`;
    if (pendingOpsRef.current.has(opKey)) return;

    const idx = jobs.findIndex((j) => j.id === postId);
    if (idx < 0) return;
    const removedItem = jobs[idx];

    pendingOpsRef.current.add(opKey);
    setJobs((prev) => prev.filter((j) => j.id !== postId));

    try {
      const res = await apiFetch(`/api/posts/${postId}/save`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không bỏ lưu được bài đăng"));
      }
      const data = await res.json();
      if (data.is_saved) {
        setJobs((prev) => {
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, {
            ...removedItem,
            is_saved: true,
          });
          return next;
        });
      }
    } catch {
      setJobs((prev) => {
        const next = [...prev];
        next.splice(Math.min(idx, next.length), 0, removedItem);
        return next;
      });
    } finally {
      pendingOpsRef.current.delete(opKey);
    }
  };

  const handleCommentCountChange = (postId, nextCountOrUpdater) => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== postId) return j;
        const nextCount =
          typeof nextCountOrUpdater === "function"
            ? nextCountOrUpdater(j.comment_count || 0)
            : nextCountOrUpdater;
        return { ...j, comment_count: Math.max(0, nextCount) };
      }),
    );
  };

  const handleApplyToggle = (targetJob) => {
    if (!targetJob || targetJob.my_request_status || targetJob.applied) return;
    setRequestModalJob(targetJob);
  };

  const handlePostSaved = (updatedPost) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === updatedPost.id
          ? { ...enrichSavedPost(updatedPost), applied: j.applied }
          : j,
      ),
    );
    setEditingPost(null);
  };

  const handleDeletePost = async (postId) => {
    const res = await apiFetch(`/api/posts/${postId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      throw new Error(await parseApiError(res, "Không xóa được bài đăng"));
    }
    setJobs((prev) => prev.filter((j) => j.id !== postId));
  };

  const query = keyword.trim().toLowerCase();
  const filteredJobs = query
    ? jobs.filter((job) =>
        [
          job.title,
          job.author?.username,
          job.work_address,
          job.content,
          job.note,
          job.wage_amount,
        ]
          .filter((v) => v !== null && v !== undefined)
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : jobs;

  return (
    <section className="job-feed">
      <div className="jc-saved-header">
        <div>
          <h2>Tin &amp; hồ sơ đã lưu</h2>
          <p>Các bài tuyển dụng và hồ sơ tìm việc bạn đã đánh dấu để xem lại.</p>
        </div>
      </div>

      {loading && (
        <article className="job-card">
          <p className="author-sub">Đang tải danh sách đã lưu...</p>
        </article>
      )}

      {!loading && errorMsg && (
        <article className="job-card">
          <p className="author-sub" style={{ color: "#b91c1c" }}>
            {errorMsg}
          </p>
        </article>
      )}

      {!loading && !errorMsg && filteredJobs.length === 0 && (
        <article className="job-card">
          <p className="author-sub">
            {query
              ? "Không tìm thấy bài đã lưu phù hợp."
              : "Bạn chưa lưu bài đăng nào."}
          </p>
        </article>
      )}

      {filteredJobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          currentUser={user}
          onReactionToggle={handleReactionToggle}
          onSaveToggle={handleSaveToggle}
          onCommentCountChange={handleCommentCountChange}
          onApplyToggle={handleApplyToggle}
          onEditPost={setEditingPost}
          onDeletePost={handleDeletePost}
        />
      ))}

      {editingPost && (
        <CreatePostModal
          user={user}
          editingPost={editingPost}
          onClose={() => setEditingPost(null)}
          onSaved={handlePostSaved}
        />
      )}

      {requestModalJob && (
        <JobRequestModal
          mode={requestModalJob.post_type === "seeking" ? "invite" : "apply"}
          post={requestModalJob}
          onClose={() => setRequestModalJob(null)}
          onSuccess={(created) => {
            setJobs((prev) =>
              prev.map((j) =>
                j.id === requestModalJob.id
                  ? {
                      ...j,
                      my_request_id: created.id,
                      my_request_status: created.status,
                      my_request_type: created.request_type,
                      applied: true,
                    }
                  : j,
              ),
            );
            setRequestModalJob(null);
          }}
        />
      )}
    </section>
  );
}
