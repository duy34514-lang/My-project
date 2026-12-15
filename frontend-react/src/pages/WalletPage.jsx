import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiFetch, parseApiError } from "../lib/api.js";
import "../styles/wallet.css";

const DEPOSIT_PRESETS = [100_000, 200_000, 500_000, 1_000_000];
const BANK_SUGGESTIONS = [
  "MB BANK",
  "VIETCOMBANK",
  "TECHCOMBANK",
  "VPBANK",
  "BIDV",
  "ACB",
  "TPBANK",
];

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString("vi-VN")}đ`;
}

function formatDateTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRelative(iso) {
  if (!iso) return "Vừa xong";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Vừa xong";
  const sec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (sec < 60) return "Vừa xong";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} giờ trước`;
  return formatDateTime(iso);
}

function getMonthOptions() {
  const opts = [{ value: "", label: "Tất cả tháng" }];
  const now = new Date();
  for (let i = 0; i < 6; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    opts.push({ value: `${yyyy}-${mm}`, label: `Tháng ${mm}/${yyyy}` });
  }
  return opts;
}

/** Deterministic offline-safe SVG QR badge keyed to transfer ref + amount */
function MockQrCodeSvg({ seedText }) {
  const size = 21;
  const cells = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < seedText.length; i += 1) {
      hash ^= seedText.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const grid = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const inTopLeft = r < 7 && c < 7;
        const inTopRight = r < 7 && c >= size - 7;
        const inBottomLeft = r >= size - 7 && c < 7;
        if (inTopLeft || inTopRight || inBottomLeft) {
          const lr = inBottomLeft ? r - (size - 7) : r;
          const lc = inTopRight ? c - (size - 7) : c;
          const border = lr === 0 || lr === 6 || lc === 0 || lc === 6;
          const inner = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
          if (border || inner) grid.push(`${r}-${c}`);
        } else {
          const bit = ((hash >>> ((r * 5 + c) % 24)) ^ (r * 7 + c * 11)) & 1;
          if (bit === 1) grid.push(`${r}-${c}`);
        }
      }
    }
    return grid;
  }, [seedText]);

  return (
    <svg
      width="176"
      height="176"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Mã VietQR giả lập"
      style={{
        background: "#ffffff",
        padding: "10px",
        borderRadius: "10px",
        border: "1px solid #cbd5e1",
      }}
    >
      {cells.map((key) => {
        const [r, c] = key.split("-").map(Number);
        return <rect key={key} x={c} y={r} width="1" height="1" fill="#0f172a" />;
      })}
    </svg>
  );
}

export default function WalletPage() {
  const [searchParams] = useSearchParams();
  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");

  const [category, setCategory] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("");
  const [searchCode, setSearchCode] = useState(() => searchParams.get("q") || "");

  useEffect(() => {
    const qParam = searchParams.get("q");
    if (qParam == null) return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) setSearchCode(qParam);
    });
    return () => {
      active = false;
    };
  }, [searchParams]);

  // Deposit Modal
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState("500000");
  const [depositIntent, setDepositIntent] = useState(null);
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositErr, setDepositErr] = useState("");

  // Withdraw Modal
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("200000");
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawErr, setWithdrawErr] = useState("");

  // Bank Account Modal
  const [bankOpen, setBankOpen] = useState(false);
  const [bankName, setBankName] = useState("MB BANK");
  const [bankAccountNo, setBankAccountNo] = useState("");
  const [bankAccountHolder, setBankAccountHolder] = useState("");
  const [bankBusy, setBankBusy] = useState(false);
  const [bankErr, setBankErr] = useState("");

  const monthOptions = useMemo(() => getMonthOptions(), []);

  const fetchWalletData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== "all") qs.set("category", category);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (monthFilter) qs.set("month", monthFilter);
      if (searchCode.trim()) qs.set("q", searchCode.trim());

      const [meRes, txRes] = await Promise.all([
        apiFetch("/api/wallet/me"),
        apiFetch(`/api/wallet/transactions?${qs.toString()}`),
      ]);
      if (!meRes.ok) {
        throw new Error(await parseApiError(meRes, "Không tải được thông tin ví"));
      }
      if (!txRes.ok) {
        throw new Error(await parseApiError(txRes, "Không tải được lịch sử giao dịch"));
      }
      const [meData, txData] = await Promise.all([meRes.json(), txRes.json()]);
      setWallet(meData);
      setTransactions(Array.isArray(txData) ? txData : []);
      setPageError("");
    } catch (err) {
      setPageError(err.message || "Không tải được dữ liệu ví");
    } finally {
      setLoading(false);
    }
  }, [category, monthFilter, searchCode, statusFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchWalletData();
    });
    return () => {
      active = false;
    };
  }, [fetchWalletData]);

  const openBankModal = () => {
    setBankName(wallet?.bank_name || "MB BANK");
    setBankAccountNo(wallet?.bank_account_number || "");
    setBankAccountHolder(wallet?.bank_account_holder || "");
    setBankErr("");
    setBankOpen(true);
  };

  const handleSaveBankAccount = async (e) => {
    e.preventDefault();
    if (bankBusy) return;
    setBankErr("");
    setBankBusy(true);
    try {
      const res = await apiFetch("/api/wallet/bank-account", {
        method: "PUT",
        body: JSON.stringify({
          bank_name: bankName.trim(),
          bank_account_number: bankAccountNo.trim(),
          bank_account_holder: bankAccountHolder.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Lưu tài khoản ngân hàng thất bại"));
      }
      const updated = await res.json();
      setWallet(updated);
      setBankOpen(false);
      setNotice("Đã cập nhật tài khoản ngân hàng liên kết.");
    } catch (err) {
      setBankErr(err.message || "Không lưu được thông tin ngân hàng");
    } finally {
      setBankBusy(false);
    }
  };

  const handleCreateDeposit = async (e) => {
    e.preventDefault();
    if (depositBusy) return;
    const rawNum = Number(depositAmount);
    if (!Number.isInteger(rawNum) || rawNum < 10_000 || rawNum > 50_000_000) {
      setDepositErr("Số tiền nạp phải là số nguyên từ 10.000đ đến 50.000.000đ.");
      return;
    }
    setDepositBusy(true);
    setDepositErr("");
    try {
      const res = await apiFetch("/api/wallet/deposits", {
        method: "POST",
        body: JSON.stringify({ amount: rawNum }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tạo được lệnh nạp tiền"));
      }
      const intent = await res.json();
      setDepositIntent(intent);
      fetchWalletData();
    } catch (err) {
      setDepositErr(err.message || "Không tạo được lệnh nạp tiền");
    } finally {
      setDepositBusy(false);
    }
  };

  const handleMockConfirm = async () => {
    if (!depositIntent?.transaction?.id || depositBusy) return;
    setDepositBusy(true);
    setDepositErr("");
    try {
      const res = await apiFetch(
        `/api/wallet/deposits/${depositIntent.transaction.id}/mock-confirm`,
        { method: "POST" }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Xác nhận nạp tiền thất bại"));
      }
      await res.json();
      setDepositOpen(false);
      setDepositIntent(null);
      setNotice(
        `Nạp thành công ${formatVnd(depositIntent.amount)} vào số dư khả dụng!`
      );
      await fetchWalletData();
    } catch (err) {
      setDepositErr(err.message || "Xác nhận nạp tiền thất bại");
    } finally {
      setDepositBusy(false);
    }
  };

  const handleSubmitWithdraw = async (e) => {
    e.preventDefault();
    if (withdrawBusy) return;
    const rawNum = Number(withdrawAmount);
    if (!Number.isInteger(rawNum) || rawNum < 10_000 || rawNum > 50_000_000) {
      setWithdrawErr("Số tiền rút phải là số nguyên từ 10.000đ đến 50.000.000đ.");
      return;
    }
    if (!wallet?.bank_account_number) {
      setWithdrawErr("Vui lòng liên kết tài khoản ngân hàng trước khi rút tiền.");
      return;
    }
    setWithdrawBusy(true);
    setWithdrawErr("");
    try {
      const res = await apiFetch("/api/wallet/withdraw", {
        method: "POST",
        body: JSON.stringify({ amount: rawNum }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không gửi được yêu cầu rút tiền"));
      }
      await res.json();
      setWithdrawOpen(false);
      setNotice(
        `Đã tạo lệnh rút ${formatVnd(rawNum)}. Tiền được tạm khóa chờ Admin duyệt.`
      );
      await fetchWalletData();
    } catch (err) {
      setWithdrawErr(err.message || "Không gửi được yêu cầu rút tiền");
    } finally {
      setWithdrawBusy(false);
    }
  };

  const getStatusBadge = (tx) => {
    if (tx.tx_type === "escrow_freeze" && tx.status === "pending") {
      return {
        cls: "frozen",
        icon: "bi-lock-fill",
        label: "Tạm giữ (frozen)",
      };
    }
    if (tx.status === "completed") {
      return {
        cls: "completed",
        icon: "bi-check-circle-fill",
        label: "Thành công (completed)",
      };
    }
    if (tx.status === "pending") {
      return {
        cls: "pending",
        icon: "bi-hourglass-split",
        label: "Chờ duyệt (pending)",
      };
    }
    if (tx.status === "reversed") {
      return {
        cls: "reversed",
        icon: "bi-arrow-counterclockwise",
        label: "Đã hoàn (reversed)",
      };
    }
    return {
      cls: "failed",
      icon: "bi-x-circle-fill",
      label: "Thất bại (failed)",
    };
  };

  const firstFrozen = wallet?.active_frozen_items?.[0] || null;

  return (
    <div className="wallet-page">
      <div className="wallet-breadcrumb">
        <Link to="/">Trang chủ</Link>
        <span>/</span>
        <span>Ví tiền & Thanh toán</span>
      </div>

      <header className="wallet-header">
        <h1>Ví tiền & Thanh toán</h1>
        <p>Quản lý số dư, nạp/rút tiền, tiền bảo lãnh và lịch sử giao dịch ví cá nhân</p>
      </header>

      {notice && (
        <div className="wallet-banner-ok" role="status">
          <span>
            <i className="bi bi-check-circle-fill"></i> {notice}
          </span>
          <button type="button" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}

      {pageError && (
        <div className="wallet-banner-err" role="alert">
          <span>
            <i className="bi bi-exclamation-triangle-fill"></i> {pageError}
          </span>
          <button type="button" onClick={fetchWalletData}>
            Thử lại
          </button>
        </div>
      )}

      {/* 3 KPI CARDS */}
      <section className="wallet-kpi-grid">
        <article className="wallet-kpi-card">
          <div className="wallet-kpi-label">
            <i className="bi bi-wallet2" style={{ color: "#ea580c" }}></i>
            <span>Số dư khả dụng</span>
          </div>
          <div className="wallet-kpi-value">
            {Number(wallet?.balance || 0).toLocaleString("vi-VN")}
            <span className="vnd-orange">đ</span>
          </div>
          <div className="wallet-kpi-sub">
            Cập nhật: {formatRelative(wallet?.updated_at)} •{" "}
            {wallet?.bank_name ? `Ví liên kết ${wallet.bank_name}` : "Chưa liên kết ngân hàng"}
          </div>
          <div className="wallet-kpi-actions">
            <button
              type="button"
              className="w-btn-orange"
              onClick={() => {
                setDepositIntent(null);
                setDepositAmount("500000");
                setDepositErr("");
                setDepositOpen(true);
              }}
            >
              <i className="bi bi-plus-lg"></i> Nạp tiền
            </button>
            <button
              type="button"
              className="w-btn-outline"
              onClick={() => {
                setWithdrawAmount(
                  wallet?.balance ? String(Math.min(200_000, wallet.balance)) : "200000"
                );
                setWithdrawErr("");
                setWithdrawOpen(true);
              }}
            >
              <i className="bi bi-box-arrow-up"></i> Rút tiền
            </button>
          </div>
        </article>

        <article className="wallet-kpi-card">
          <div className="wallet-kpi-label">
            <i className="bi bi-lock-fill" style={{ color: "#d97706" }}></i>
            <span>Số tiền tạm giữ / bảo lãnh</span>
          </div>
          <div className="wallet-kpi-value amber">
            {formatVnd(wallet?.frozen_balance || 0)}
          </div>
          <div className="wallet-freeze-box">
            <i className="bi bi-lock-fill"></i>
            <div>
              {firstFrozen ? (
                <>
                  {firstFrozen.tx_type === "escrow_freeze" ? (
                    <>
                      Đang đóng băng bảo lãnh{" "}
                      <strong>{firstFrozen.post_title || `Job #${firstFrozen.job_request_id}`}</strong>{" "}
                      ({formatVnd(firstFrozen.amount)})
                    </>
                  ) : (
                    <>
                      Đang tạm giữ chờ Admin duyệt rút tiền{" "}
                      <strong>{formatVnd(firstFrozen.amount)}</strong>
                    </>
                  )}
                  {wallet.active_frozen_items.length > 1 &&
                    ` (+${wallet.active_frozen_items.length - 1} khoản khác)`}
                </>
              ) : (
                "Hiện không có khoản bảo lãnh ca làm hay lệnh rút tiền nào đang tạm giữ."
              )}
            </div>
          </div>
          <div className="wallet-kpi-sub">
            Tự động giải ngân sau khi hoàn thành ca & xác nhận
          </div>
        </article>

        <article className="wallet-kpi-card">
          <div className="wallet-kpi-label">
            <i className="bi bi-credit-card-2-front" style={{ color: "#3b82f6" }}></i>
            <span>Tài khoản liên kết</span>
          </div>
          <div className="wallet-bank-row">
            <span className="wallet-bank-badge">
              <i className="bi bi-bank"></i>
            </span>
            <div>
              {wallet?.bank_name && wallet?.bank_account_masked ? (
                <>
                  <div>
                    {wallet.bank_name} - {wallet.bank_account_masked}
                  </div>
                  <div className="wallet-kpi-sub">{wallet.bank_account_holder}</div>
                </>
              ) : (
                <div style={{ color: "#64748b", fontWeight: 600 }}>
                  Chưa liên kết tài khoản ngân hàng
                </div>
              )}
            </div>
          </div>
          <div className="wallet-kpi-sub">
            Hạn mức rút tiền: 50.000.000đ/ngày (Đã dùng:{" "}
            {formatVnd(wallet?.daily_withdraw_used || 0)})
          </div>
          <button type="button" className="wallet-link-btn" onClick={openBankModal}>
            {wallet?.bank_account_number ? "Đổi tài khoản" : "Liên kết tài khoản"}
          </button>
        </article>
      </section>

      {/* FILTER BAR & TRANSACTION HISTORY */}
      <section className="wallet-history-card">
        <div className="wallet-toolbar">
          <div className="wallet-tabs">
            <button
              type="button"
              className={`wallet-tab-pill ${category === "all" ? "active" : ""}`}
              onClick={() => setCategory("all")}
            >
              Tất cả giao dịch ({wallet?.total_transactions ?? transactions.length})
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${category === "deposit" ? "active" : ""}`}
              onClick={() => setCategory("deposit")}
            >
              <i className="bi bi-download"></i> Nạp tiền
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${category === "withdraw" ? "active" : ""}`}
              onClick={() => setCategory("withdraw")}
            >
              <i className="bi bi-upload"></i> Rút tiền
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${category === "payout" ? "active" : ""}`}
              onClick={() => setCategory("payout")}
            >
              <i className="bi bi-briefcase"></i> Tiền công & Thưởng
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${category === "escrow" ? "active" : ""}`}
              onClick={() => setCategory("escrow")}
            >
              <i className="bi bi-lock"></i> Tiền bảo lãnh
            </button>
          </div>

          <div className="wallet-filters">
            <select
              className="wallet-select"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            >
              {monthOptions.map((m) => (
                <option key={m.value || "all"} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              className="wallet-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Trạng thái: Tất cả</option>
              <option value="completed">Thành công</option>
              <option value="pending">Đang chờ / Tạm giữ</option>
              <option value="reversed">Đã hoàn trả</option>
              <option value="failed">Thất bại</option>
            </select>

            <div className="wallet-search-box">
              <i className="bi bi-search"></i>
              <input
                type="search"
                placeholder="Tìm mã giao dịch..."
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="wallet-tx-list">
          {loading && transactions.length === 0 && (
            <p className="wallet-empty">Đang tải lịch sử giao dịch...</p>
          )}

          {!loading && transactions.length === 0 && (
            <p className="wallet-empty">
              Chưa có giao dịch nào khớp bộ lọc. Hãy bấm <strong>+ Nạp tiền</strong> để bắt
              đầu trải nghiệm.
            </p>
          )}

          {transactions.map((tx) => {
            const badge = getStatusBadge(tx);
            const sign =
              tx.direction === "in" ? "+" : tx.direction === "out" ? "-" : "";
            return (
              <div key={tx.id} className="wallet-tx-row">
                <div className="wallet-tx-left">
                  <span className={`wallet-tx-icon ${tx.direction}`}>
                    <i
                      className={`bi ${
                        tx.direction === "in"
                          ? "bi-box-arrow-in-down"
                          : tx.direction === "freeze"
                            ? "bi-lock-fill"
                            : "bi-box-arrow-up-right"
                      }`}
                    ></i>
                  </span>
                  <div className="wallet-tx-info">
                    <div className="wallet-tx-title">{tx.title}</div>
                    <div className="wallet-tx-meta">
                      Loại: {tx.type_label}
                      {tx.provider_ref ? ` • Mã: ${tx.provider_ref}` : ""} •{" "}
                      {formatDateTime(tx.created_at)}
                    </div>
                  </div>
                </div>

                <div className="wallet-tx-right">
                  {tx.tx_type === "deposit" &&
                    tx.status === "pending" &&
                    wallet?.payment_mode === "mock" && (
                      <button
                        type="button"
                        className="w-btn-green"
                        style={{ height: "30px", fontSize: "12px", padding: "0 10px" }}
                        onClick={() => {
                          setDepositIntent({
                            transaction: tx,
                            payment_mode: "mock",
                            provider_ref: tx.provider_ref || `TX-${tx.id}`,
                            amount: tx.amount,
                            bank_name: "MB BANK",
                            account_number: "888812345678",
                            account_holder: "CONG TY CASUAL JOB ESCROW",
                            transfer_content: `NAPVI ${tx.provider_ref || tx.id}`,
                            can_mock_confirm: true,
                          });
                          setDepositErr("");
                          setDepositOpen(true);
                        }}
                      >
                        Mở QR thanh toán
                      </button>
                    )}

                  <span className={`wallet-tx-amount ${tx.direction}`}>
                    {sign}
                    {formatVnd(tx.amount)}
                  </span>

                  <span className={`wallet-status-pill ${badge.cls}`}>
                    <i className={`bi ${badge.icon}`}></i> {badge.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* MODAL NẠP TIỀN (MOCK VIETQR) */}
      {depositOpen && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !depositBusy) setDepositOpen(false);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Nạp tiền vào ví {wallet?.payment_mode === "mock" ? "(Mock VietQR)" : ""}</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={depositBusy}
                onClick={() => setDepositOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            {depositErr && (
              <div className="wallet-banner-err">
                <span>{depositErr}</span>
              </div>
            )}

            {!depositIntent ? (
              <form onSubmit={handleCreateDeposit} className="wallet-field" style={{ gap: 12 }}>
                <div className="wallet-field">
                  <label>Chọn nhanh mệnh giá</label>
                  <div className="wallet-presets">
                    {DEPOSIT_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        className={`wallet-preset-btn ${
                          Number(depositAmount) === amt ? "active" : ""
                        }`}
                        onClick={() => setDepositAmount(String(amt))}
                      >
                        {formatVnd(amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wallet-field">
                  <label htmlFor="w-deposit-amt">Số tiền muốn nạp (VNĐ)</label>
                  <input
                    id="w-deposit-amt"
                    type="number"
                    min={10_000}
                    max={50_000_000}
                    step={10_000}
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="w-btn-orange" disabled={depositBusy}>
                  {depositBusy ? "Đang tạo mã QR..." : "Tạo mã VietQR thanh toán"}
                </button>
              </form>
            ) : (
              <>
                <div className="wallet-qr-box">
                  <MockQrCodeSvg
                    seedText={`${depositIntent.provider_ref}-${depositIntent.amount}`}
                  />
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>
                    Quét mã QR hoặc bấm Giả lập thanh toán bên dưới
                  </div>
                  <div className="wallet-qr-details">
                    <div className="wallet-qr-line">
                      <span>Ngân hàng:</span>
                      <strong>{depositIntent.bank_name}</strong>
                    </div>
                    <div className="wallet-qr-line">
                      <span>Số tài khoản:</span>
                      <strong>{depositIntent.account_number}</strong>
                    </div>
                    <div className="wallet-qr-line">
                      <span>Chủ tài khoản:</span>
                      <strong>{depositIntent.account_holder}</strong>
                    </div>
                    <div className="wallet-qr-line">
                      <span>Số tiền:</span>
                      <strong style={{ color: "#ea580c" }}>
                        {formatVnd(depositIntent.amount)}
                      </strong>
                    </div>
                    <div className="wallet-qr-line">
                      <span>Nội dung CK:</span>
                      <strong>{depositIntent.transfer_content}</strong>
                    </div>
                  </div>
                </div>

                {depositIntent.can_mock_confirm && (
                  <button
                    type="button"
                    className="w-btn-green"
                    disabled={depositBusy}
                    onClick={handleMockConfirm}
                  >
                    <i className="bi bi-check-circle-fill"></i>
                    {depositBusy
                      ? "Đang cộng tiền vào ví..."
                      : "Giả lập thanh toán thành công"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL RÚT TIỀN */}
      {withdrawOpen && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !withdrawBusy) setWithdrawOpen(false);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Rút tiền về tài khoản ngân hàng</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={withdrawBusy}
                onClick={() => setWithdrawOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            {withdrawErr && (
              <div className="wallet-banner-err">
                <span>{withdrawErr}</span>
              </div>
            )}

            <div className="wallet-qr-details">
              <div className="wallet-qr-line">
                <span>Số dư khả dụng:</span>
                <strong>{formatVnd(wallet?.balance || 0)}</strong>
              </div>
              <div className="wallet-qr-line">
                <span>Tài khoản nhận:</span>
                <strong>
                  {wallet?.bank_name && wallet?.bank_account_masked
                    ? `${wallet.bank_name} - ${wallet.bank_account_masked}`
                    : "Chưa liên kết"}
                </strong>
              </div>
            </div>

            {!wallet?.bank_account_number && (
              <button
                type="button"
                className="w-btn-outline"
                onClick={() => {
                  setWithdrawOpen(false);
                  openBankModal();
                }}
              >
                Liên kết tài khoản ngân hàng ngay
              </button>
            )}

            <form onSubmit={handleSubmitWithdraw} className="wallet-field" style={{ gap: 12 }}>
              <div className="wallet-field">
                <label htmlFor="w-withdraw-amt">Số tiền rút (VNĐ)</label>
                <input
                  id="w-withdraw-amt"
                  type="number"
                  min={10_000}
                  max={50_000_000}
                  step={10_000}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  required
                />
              </div>

              <p style={{ fontSize: 12, color: "#64748b", lineHeight: 1.45 }}>
                Tiền rút sẽ được chuyển tạm sang <strong>Số tiền tạm giữ</strong> với trạng
                thái <strong>pending</strong> cho đến khi Quản trị viên duyệt chuyển khoản.
              </p>

              <button
                type="submit"
                className="w-btn-orange"
                disabled={withdrawBusy || !wallet?.bank_account_number}
              >
                {withdrawBusy ? "Đang gửi lệnh rút..." : "Xác nhận yêu cầu rút tiền"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ĐỔI TÀI KHOẢN NGÂN HÀNG */}
      {bankOpen && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bankBusy) setBankOpen(false);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Liên kết tài khoản ngân hàng</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={bankBusy}
                onClick={() => setBankOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            {bankErr && (
              <div className="wallet-banner-err">
                <span>{bankErr}</span>
              </div>
            )}

            <form onSubmit={handleSaveBankAccount} className="wallet-field" style={{ gap: 12 }}>
              <div className="wallet-field">
                <label htmlFor="w-bank-name">Ngân hàng</label>
                <select
                  id="w-bank-name"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                >
                  {BANK_SUGGESTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="wallet-field">
                <label htmlFor="w-bank-no">Số tài khoản</label>
                <input
                  id="w-bank-no"
                  type="text"
                  placeholder="Ví dụ: 888812345678"
                  value={bankAccountNo}
                  onChange={(e) => setBankAccountNo(e.target.value)}
                  required
                />
              </div>

              <div className="wallet-field">
                <label htmlFor="w-bank-holder">Tên chủ tài khoản (không dấu)</label>
                <input
                  id="w-bank-holder"
                  type="text"
                  placeholder="Ví dụ: TRUONG CONG DUY"
                  value={bankAccountHolder}
                  onChange={(e) => setBankAccountHolder(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="w-btn-orange" disabled={bankBusy}>
                {bankBusy ? "Đang lưu..." : "Lưu tài khoản ngân hàng"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
