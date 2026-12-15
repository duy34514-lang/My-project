import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiFetch, parseApiError } from "../lib/api.js";

const DEBOUNCE_MS = 220;
const CLIENT_CACHE_TTL_MS = 20000;
const CLIENT_CACHE_MAX = 60;

function stripVietnameseForMatch(str) {
  return String(str || "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function HighlightText({ text, query }) {
  const source = String(text || "");
  const cleanQuery = stripVietnameseForMatch(query).trim();
  if (!source || !cleanQuery) return source;

  // Build char-by-char index map from normalized chars back to original string indices
  const normChars = [];
  const origIndices = [];
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    for (let j = 0; j < ch.length; j += 1) {
      normChars.push(ch[j]);
      origIndices.push(i);
    }
  }
  const normStr = normChars.join("");
  const tokens = Array.from(
    new Set(cleanQuery.split(/\s+/).filter((t) => t.length >= 2))
  );
  if (tokens.length === 0) return source;

  const ranges = [];
  for (const tok of tokens) {
    let startIdx = 0;
    while (startIdx < normStr.length) {
      const hit = normStr.indexOf(tok, startIdx);
      if (hit === -1) break;
      const origStart = origIndices[hit];
      const origEnd = origIndices[hit + tok.length - 1] + 1;
      ranges.push([origStart, origEnd]);
      startIdx = hit + tok.length;
    }
  }
  if (ranges.length === 0) return source;

  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [ranges[0]];
  for (let i = 1; i < ranges.length; i += 1) {
    const prev = merged[merged.length - 1];
    if (ranges[i][0] <= prev[1]) {
      prev[1] = Math.max(prev[1], ranges[i][1]);
    } else {
      merged.push(ranges[i]);
    }
  }

  const nodes = [];
  let cursor = 0;
  merged.forEach(([s, e], idx) => {
    if (cursor < s) nodes.push(source.slice(cursor, s));
    nodes.push(
      <mark key={`${s}-${idx}`} className="qs-hl">
        {source.slice(s, e)}
      </mark>
    );
    cursor = e;
  });
  if (cursor < source.length) nodes.push(source.slice(cursor));
  return nodes;
}

function formatVnd(amount) {
  if (amount == null) return "";
  return `${Number(amount).toLocaleString("vi-VN")}đ`;
}

export default function QuickSearchBox({
  keyword = "",
  onKeywordChange,
  searchInputRef,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const wrapRef = useRef(null);
  const localInputRef = useRef(null);
  const inputRef = searchInputRef || localInputRef;
  const cacheRef = useRef(new Map());
  const abortRef = useRef(null);

  const [inputValue, setInputValue] = useState(keyword);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [result, setResult] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = inputValue.trim();

  // Ctrl+K / Cmd+K shortcut + Escape/outside click closing
  useEffect(() => {
    const onGlobalKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [inputRef]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const executeSearch = useCallback(async (qStr, forceRefresh = false) => {
    const qClean = qStr.trim();
    if (!qClean) {
      setResult(null);
      setErrorMsg("");
      setLoading(false);
      return;
    }

    const cacheKey = qClean.toLowerCase();
    if (!forceRefresh) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        cacheRef.current.delete(cacheKey);
        cacheRef.current.set(cacheKey, cached);
        setResult(cached.data);
        setErrorMsg("");
        setLoading(false);
        setActiveIndex(-1);
        return;
      }
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg("");
    try {
      const res = await apiFetch(
        `/api/search/quick?q=${encodeURIComponent(qClean)}&limit=4`,
        { signal: controller.signal }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tìm kiếm được dữ liệu"));
      }
      const data = await res.json();
      cacheRef.current.set(cacheKey, {
        data,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
      });
      if (cacheRef.current.size > CLIENT_CACHE_MAX) {
        const oldestKey = cacheRef.current.keys().next().value;
        cacheRef.current.delete(oldestKey);
      }
      setResult(data);
      setActiveIndex(-1);
    } catch (err) {
      if (err?.name === "AbortError") return;
      setErrorMsg(err.message || "Lỗi kết nối khi tìm kiếm nhanh");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!trimmedQuery) {
      if (abortRef.current) abortRef.current.abort();
      return undefined;
    }
    const timer = setTimeout(() => {
      executeSearch(trimmedQuery);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [executeSearch, trimmedQuery]);

  const applyFeedFilter = useCallback(
    (nextKw) => {
      const kw = (nextKw ?? inputValue).trim();
      onKeywordChange?.(kw);
      setOpen(false);
      if (location.pathname !== "/") {
        navigate("/");
      }
    },
    [inputValue, location.pathname, navigate, onKeywordChange]
  );

  const flatItems = useMemo(() => {
    if (!result) return [];
    const list = [];
    (result.posts?.items || []).forEach((item) =>
      list.push({ group: "posts", item })
    );
    (result.jobs?.items || []).forEach((item) =>
      list.push({ group: "jobs", item })
    );
    (result.chats?.items || []).forEach((item) =>
      list.push({ group: "chats", item })
    );
    (result.wallet?.items || []).forEach((item) =>
      list.push({ group: "wallet", item })
    );
    (result.saved?.items || []).forEach((item) =>
      list.push({ group: "saved", item })
    );
    return list;
  }, [result]);

  const handleSelectEntry = useCallback(
    (entry) => {
      setOpen(false);
      const { group, item } = entry;
      if (group === "posts") {
        onKeywordChange?.(item.title);
        setInputValue(item.title);
        if (location.pathname !== "/") navigate("/");
        return;
      }
      navigate(item.link_url || "/");
    },
    [location.pathname, navigate, onKeywordChange]
  );

  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputValue(val);
    if (!val.trim()) {
      setResult(null);
      setErrorMsg("");
      setActiveIndex(-1);
      onKeywordChange?.("");
      return;
    }
    setOpen(true);
    if (location.pathname === "/") {
      onKeywordChange?.(val);
    }
  };

  const handleClear = () => {
    setInputValue("");
    setResult(null);
    setErrorMsg("");
    setActiveIndex(-1);
    onKeywordChange?.("");
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      if (!open) setOpen(true);
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
      return;
    }
    if (e.key === "ArrowUp") {
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) =>
        prev <= 0 ? flatItems.length - 1 : prev - 1
      );
      return;
    }
    if (e.key === "Enter") {
      if (open && activeIndex >= 0 && flatItems[activeIndex]) {
        e.preventDefault();
        handleSelectEntry(flatItems[activeIndex]);
      } else if (trimmedQuery) {
        e.preventDefault();
        applyFeedFilter(trimmedQuery);
      }
    }
  };

  const groupsConfig = [
    {
      key: "posts",
      label: "Bài viết bảng tin",
      icon: "bi-briefcase-fill",
      moreLabel: "Lọc trên bảng tin",
      onMore: () => applyFeedFilter(trimmedQuery),
    },
    {
      key: "jobs",
      label: "Đang làm / Ứng tuyển",
      icon: "bi-lightning-charge-fill",
      moreLabel: "Xem công việc",
      onMore: () => {
        setOpen(false);
        navigate("/applied");
      },
    },
    {
      key: "chats",
      label: "Đoạn chat",
      icon: "bi-chat-dots-fill",
      moreLabel: "Mở tin nhắn",
      onMore: () => {
        setOpen(false);
        navigate("/chat");
      },
    },
    {
      key: "wallet",
      label: "Ví & Giao dịch",
      icon: "bi-wallet2",
      moreLabel: "Xem ví",
      onMore: () => {
        setOpen(false);
        navigate(`/wallet?q=${encodeURIComponent(trimmedQuery)}`);
      },
    },
    {
      key: "saved",
      label: "Tin đã lưu",
      icon: "bi-bookmark-fill",
      moreLabel: "Xem đã lưu",
      onMore: () => {
        setOpen(false);
        navigate("/saved");
      },
    },
  ];

  // Precompute flat index offsets for keyboard selection highlight
  let runningIdx = 0;

  return (
    <div ref={wrapRef} className="qs-wrap">
      <div className="search-box qs-search-box">
        <i className="bi bi-search"></i>
        <input
          ref={inputRef}
          type="search"
          placeholder="Tìm kiếm nhanh (bài viết, ví, chat, đang làm...)"
          aria-label="Tìm kiếm nhanh"
          aria-expanded={open && Boolean(trimmedQuery)}
          value={inputValue}
          onChange={handleInputChange}
          onFocus={() => {
            if (trimmedQuery) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {inputValue ? (
          <button
            type="button"
            className="qs-clear-btn"
            aria-label="Xóa từ khóa"
            onClick={handleClear}
          >
            ×
          </button>
        ) : (
          <span className="qs-kbd-hint">Ctrl+K</span>
        )}
      </div>

      {open && trimmedQuery && (
        <div
          className="qs-dropdown"
          role="listbox"
          aria-label="Kết quả tìm kiếm nhanh 5 nhóm"
        >
          <div className="qs-head">
            <div className="qs-head-top">
              <div className="qs-head-left">
                <i className="bi bi-stars" style={{ color: "#f97316" }}></i>
                <span>
                  {loading
                    ? "Đang tìm nhanh..."
                    : result
                    ? `Tìm thấy ${result.total_count} kết quả cho "${trimmedQuery}"`
                    : `Tìm "${trimmedQuery}"`}
                </span>
              </div>
              {result?.elapsed_ms != null && !loading && (
                <span className="qs-latency-pill">{result.elapsed_ms} ms</span>
              )}
            </div>

            {result?.expanded_labels?.length > 0 && (
              <div className="qs-synonym-row">
                <span>Hiểu thêm:</span>
                {result.expanded_labels.map((lbl) => (
                  <span key={lbl} className="qs-synonym-chip">
                    {lbl}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="qs-body">
            {loading && !result && (
              <div className="qs-state">Đang quét 5 nhóm dữ liệu...</div>
            )}

            {errorMsg && (
              <div className="qs-state err">
                <div>{errorMsg}</div>
                <button
                  type="button"
                  className="qs-retry-btn"
                  onClick={() => executeSearch(trimmedQuery, true)}
                >
                  Thử lại
                </button>
              </div>
            )}

            {!errorMsg && result && result.total_count === 0 && !loading && (
              <div className="qs-state">
                Không có kết quả phù hợp trong Bài viết, Ví, Đã lưu, Đang làm hoặc Chat.
              </div>
            )}

            {!errorMsg &&
              result &&
              groupsConfig.map((grp) => {
                const groupData = result[grp.key];
                const items = groupData?.items || [];
                if (items.length === 0) return null;

                const startOffset = runningIdx;
                runningIdx += items.length;

                return (
                  <div key={grp.key} className="qs-group">
                    <div className="qs-group-head">
                      <span className="qs-group-title">
                        <i className={`bi ${grp.icon}`}></i> {grp.label} (
                        {groupData.total})
                      </span>
                      <button
                        type="button"
                        className="qs-group-more"
                        onClick={grp.onMore}
                      >
                        {grp.moreLabel} →
                      </button>
                    </div>

                    {items.map((item, idx) => {
                      const flatPos = startOffset + idx;
                      const isActive = flatPos === activeIndex;

                      if (grp.key === "posts" || grp.key === "saved") {
                        return (
                          <button
                            key={`${grp.key}-${item.id}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            className={`qs-item ${isActive ? "active" : ""}`}
                            onClick={() =>
                              handleSelectEntry({ group: grp.key, item })
                            }
                          >
                            <span className={`qs-item-ico ${grp.key}`}>
                              <i className={`bi ${grp.icon}`}></i>
                            </span>
                            <span className="qs-item-main">
                              <div className="qs-item-title">
                                <HighlightText
                                  text={item.title}
                                  query={trimmedQuery}
                                />
                              </div>
                              <div className="qs-item-sub">
                                {item.author_name}
                                {item.work_address ? ` • ${item.work_address}` : ""}
                                {item.wage_amount != null
                                  ? ` • ${formatVnd(item.wage_amount)}/${
                                      item.wage_unit === "hour" ? "giờ" : "ca"
                                    }`
                                  : ""}
                              </div>
                            </span>
                            <span className="qs-item-right">
                              {item.is_urgent && (
                                <span className="qs-tag urgent">Gấp</span>
                              )}
                              {item.is_guaranteed && (
                                <span className="qs-tag safe">Bảo lãnh</span>
                              )}
                            </span>
                          </button>
                        );
                      }

                      if (grp.key === "jobs") {
                        return (
                          <button
                            key={`jobs-${item.id}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            className={`qs-item ${isActive ? "active" : ""}`}
                            onClick={() => handleSelectEntry({ group: "jobs", item })}
                          >
                            <span className="qs-item-ico jobs">
                              <i className="bi bi-lightning-charge-fill"></i>
                            </span>
                            <span className="qs-item-main">
                              <div className="qs-item-title">
                                <HighlightText
                                  text={item.post_title}
                                  query={trimmedQuery}
                                />
                              </div>
                              <div className="qs-item-sub">
                                {item.role_in_job === "hirer" ? "Ứng viên" : "Người thuê"}:{" "}
                                {item.partner_name}
                                {item.final_payout != null
                                  ? ` • ${formatVnd(item.final_payout)}`
                                  : ""}
                              </div>
                            </span>
                            <span className="qs-item-right">
                              <span className="qs-tag info">{item.status_label}</span>
                            </span>
                          </button>
                        );
                      }

                      if (grp.key === "wallet") {
                        return (
                          <button
                            key={`wallet-${item.id}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            className={`qs-item ${isActive ? "active" : ""}`}
                            onClick={() =>
                              handleSelectEntry({ group: "wallet", item })
                            }
                          >
                            <span className="qs-item-ico wallet">
                              <i className="bi bi-wallet2"></i>
                            </span>
                            <span className="qs-item-main">
                              <div className="qs-item-title">
                                <HighlightText
                                  text={item.title}
                                  query={trimmedQuery}
                                />
                              </div>
                              <div className="qs-item-sub">
                                {item.type_label}
                                {item.provider_ref ? ` • ${item.provider_ref}` : ""}
                              </div>
                            </span>
                            <span className="qs-item-right">
                              <span
                                className={`qs-tag ${
                                  item.direction === "in"
                                    ? "safe"
                                    : item.direction === "freeze"
                                    ? "info"
                                    : "urgent"
                                }`}
                              >
                                {item.direction === "in" ? "+" : ""}
                                {formatVnd(item.amount)}
                              </span>
                            </span>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={`chats-${item.box_id}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`qs-item ${isActive ? "active" : ""}`}
                          onClick={() => handleSelectEntry({ group: "chats", item })}
                        >
                          <span className="qs-item-ico chats">
                            <i className="bi bi-chat-dots-fill"></i>
                          </span>
                          <span className="qs-item-main">
                            <div className="qs-item-title">
                              <HighlightText
                                text={item.peer_name}
                                query={trimmedQuery}
                              />
                            </div>
                            <div className="qs-item-sub">
                              <HighlightText
                                text={
                                  item.last_message ||
                                  item.active_post_title ||
                                  "Cuộc trò chuyện"
                                }
                                query={trimmedQuery}
                              />
                            </div>
                          </span>
                          <span className="qs-item-right">
                            {item.unread_count > 0 && (
                              <span className="qs-tag urgent">
                                {item.unread_count} mới
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
          </div>

          <div className="qs-footer">
            <button
              type="button"
              className="qs-footer-btn"
              onClick={() => applyFeedFilter(trimmedQuery)}
            >
              <i className="bi bi-funnel-fill"></i> Lọc trên bảng tin
            </button>
            <span className="qs-footer-hint">↑ ↓ chọn • Enter mở • Esc đóng</span>
          </div>
        </div>
      )}
    </div>
  );
}
