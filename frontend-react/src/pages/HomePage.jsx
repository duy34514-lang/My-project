import { useEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import JobComposer from "../components/JobComposer.jsx";
import JobCard from "../components/JobCard.jsx";
import QuickChat from "../components/QuickChat.jsx";
import MobileQuickChatSheet from "../components/MobileQuickChatSheet.jsx";
import CreatePostModal from "../components/CreatePostModal.jsx";
import JobRequestModal from "../components/JobRequestModal.jsx";
import { useAuth } from "../context/auth-context.js";
import { useChat } from "../context/chat-context.js";
import { apiFetch, parseApiError } from "../lib/api.js";

const AVATAR_STYLES = ["shirt-white", "shirt-blue", "shirt-orange", "shirt-dark"];

function normalizeSearchText(str) {
  return String(str || "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function enrichPost(post) {
  return {
    ...post,
    avatarClass: AVATAR_STYLES[post.id % AVATAR_STYLES.length],
    applied: false,
  };
}

export default function HomePage() {
  const navigate = useNavigate();
  const { keyword = "" } = useOutletContext() || {};
  const { user } = useAuth();
  const { boxes, loadingBoxes } = useChat();
  const [jobs, setJobs] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [feedError, setFeedError] = useState("");
  const [composerModal, setComposerModal] = useState({
    open: false,
    initialFiles: [],
    editingPost: null,
  });
  const [requestModalJob, setRequestModalJob] = useState(null);
  const [mobileQuickChatBoxId, setMobileQuickChatBoxId] = useState(null);
  const pendingOpsRef = useRef(new Set());

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch("/api/posts");
        if (!res.ok) {
          throw new Error(await parseApiError(res, "Không tải được danh sách tin"));
        }
        const data = await res.json();
        if (active) {
          setJobs(data.map(enrichPost));
          setFeedError("");
        }
      } catch (err) {
        if (active) setFeedError(err.message);
      } finally {
        if (active) setLoadingPosts(false);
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

    const current = jobs.find((j) => j.id === postId);
    if (!current) return;
    const prevSaved = Boolean(current.is_saved);

    pendingOpsRef.current.add(opKey);
    setJobs((prev) =>
      prev.map((j) => (j.id === postId ? { ...j, is_saved: !prevSaved } : j)),
    );

    try {
      const res = await apiFetch(`/api/posts/${postId}/save`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không lưu được bài đăng"));
      }
      const data = await res.json();
      setJobs((prev) =>
        prev.map((j) =>
          j.id === postId ? { ...j, is_saved: data.is_saved } : j,
        ),
      );
    } catch {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === postId ? { ...j, is_saved: prevSaved } : j,
        ),
      );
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

  const handleOpenEmptyModal = () => {
    setComposerModal({ open: true, initialFiles: [], editingPost: null });
  };

  const handleOpenWithMedia = (files) => {
    setComposerModal({ open: true, initialFiles: files, editingPost: null });
  };

  const handleEditPost = (post) => {
    setComposerModal({ open: true, initialFiles: [], editingPost: post });
  };

  const handleCloseModal = () => {
    setComposerModal({ open: false, initialFiles: [], editingPost: null });
  };

  const handlePostCreated = (createdPost) => {
    setJobs((prev) => [enrichPost(createdPost), ...prev]);
    handleCloseModal();
  };

  const handlePostSaved = (updatedPost) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === updatedPost.id
          ? { ...enrichPost(updatedPost), applied: j.applied }
          : j,
      ),
    );
    handleCloseModal();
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

  const query = normalizeSearchText(keyword.trim());
  const filteredJobs = query
    ? jobs.filter((job) =>
        normalizeSearchText(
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
        ).includes(query),
      )
    : jobs;

  return (
    <>
      <JobComposer
        onCreateClick={handleOpenEmptyModal}
        onMediaSelected={handleOpenWithMedia}
      />

      <div className="workspace-grid">
        <section className="job-feed">
          {loadingPosts && (
            <article className="job-card">
              <p className="author-sub">Đang tải danh sách bài đăng...</p>
            </article>
          )}

          {!loadingPosts && feedError && (
            <article className="job-card">
              <p className="author-sub" style={{ color: "#b91c1c" }}>
                {feedError}
              </p>
            </article>
          )}

          {!loadingPosts && !feedError && filteredJobs.length === 0 && (
            <article className="job-card">
              <p className="author-sub">
                {query
                  ? "Không tìm thấy bài đăng phù hợp."
                  : "Chưa có bài đăng nào — hãy tạo bài đăng đầu tiên."}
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
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
            />
          ))}
        </section>

        <QuickChat
          boxes={boxes}
          loading={loadingBoxes}
          currentUserId={user?.id}
          onSelectBox={(boxId) => {
            if (window.innerWidth <= 768) {
              setMobileQuickChatBoxId(boxId);
            } else {
              navigate(`/chat?boxId=${boxId}`);
            }
          }}
        />
      </div>

      {mobileQuickChatBoxId && (
        <MobileQuickChatSheet
          boxId={mobileQuickChatBoxId}
          onClose={() => setMobileQuickChatBoxId(null)}
          onExpand={(id) => {
            setMobileQuickChatBoxId(null);
            navigate(`/chat?boxId=${id}`);
          }}
        />
      )}

      {composerModal.open && (
        <CreatePostModal
          user={user}
          initialFiles={composerModal.initialFiles}
          editingPost={composerModal.editingPost}
          onClose={handleCloseModal}
          onCreated={handlePostCreated}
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
    </>
  );
}
