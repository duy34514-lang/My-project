from dataclasses import dataclass
import re
import unicodedata

# Curated casual-job domain synonyms: list of (canonical_terms_vi_display_pairs)
# Each group is a tuple of human-readable Vietnamese phrases; normalized forms are built at import time.
_RAW_SYNONYM_GROUPS: tuple[tuple[str, ...], ...] = (
    ("phục vụ", "chạy bàn", "bưng bê", "waiter", "nhà hàng", "order", "quán ăn"),
    ("pha chế", "barista", "cafe", "cà phê", "trà sữa", "đồ uống"),
    ("giao hàng", "shipper", "ship", "giao hoa", "vận chuyển", "đưa hàng"),
    ("bốc xếp", "khuân vác", "phụ kho", "đóng gói", "kiểm kho", "kho vận"),
    ("phụ bếp", "rửa bát", "rửa chén", "tạp vụ", "dọn dẹp", "vệ sinh", "lao công"),
    ("thu ngân", "bán hàng", "sale", "tư vấn", "cskh", "đứng quầy"),
    ("sự kiện", "event", "pg", "pb", "lễ tân", "bê tráp", "hội chợ"),
    ("bảo vệ", "trông xe", "giữ xe", "an ninh"),
    ("tuyển gấp", "gấp", "hỏa tốc", "khẩn cấp", "urgent", "cần ngay"),
    ("ca sáng", "ca chiều", "ca tối", "ca đêm", "casual", "part time"),
    ("dự phòng", "backup", "standby", "thay thế"),
    ("chính thức", "main"),
    ("bảo lãnh", "escrow", "đóng băng", "tạm giữ"),
    ("rút tiền", "withdraw", "ngân hàng", "chuyển khoản"),
    ("nạp tiền", "deposit", "vietqr", "qr"),
    ("tiền công", "lương", "giải ngân", "payout", "thanh toán", "trả tiền"),
)

_WALLET_TYPE_TERMS: dict[str, tuple[str, ...]] = {
    "deposit": ("nap tien", "deposit", "vietqr", "qr", "nap"),
    "withdraw": ("rut tien", "withdraw", "ngan hang", "chuyen khoan", "rut"),
    "payout": ("tien cong", "luong", "giai ngan", "payout", "nhan tien", "cong"),
    "escrow_freeze": ("bao lanh", "escrow", "dong bang", "tam giu", "ky quy"),
    "escrow_release": ("giai ngan", "escrow", "chi tra", "release"),
    "escrow_refund": ("hoan tien", "hoan tra", "refund", "escrow"),
}

_WALLET_STATUS_TERMS: dict[str, tuple[str, ...]] = {
    "pending": ("cho duyet", "pending", "dang cho", "tam giu"),
    "completed": ("thanh cong", "completed", "hoan tat", "da duyet"),
    "failed": ("that bai", "tu choi", "failed", "huy"),
    "reversed": ("dao nguoc", "hoan lai", "reversed"),
}

_JOB_STATUS_TERMS: dict[str, tuple[str, ...]] = {
    "working": ("dang lam", "working", "checkin", "check in", "trong ca"),
    "accepted": ("sap toi", "da nhan viec", "accepted", "chinh thuc", "main"),
    "moving": ("dang di chuyen", "di chuyen", "moving"),
    "standby": ("du phong", "backup", "standby", "cho thay"),
}

_NON_ALNUM_RE = re.compile(r"[^0-9a-z]+")
_AMOUNT_RE = re.compile(
    r"(?<![0-9a-z])(\d+(?:[.,]\d+)?)\s*(k|nghin|ngan|tr|trieu|m|d|dong|vnd)?(?![0-9a-z])",
    re.IGNORECASE,
)


def normalize_vi(text: str | None) -> str:
    """Normalize Vietnamese text into lowercase ASCII tokens (including đ/Đ -> d)."""
    if not text:
        return ""
    replaced = str(text).replace("đ", "d").replace("Đ", "d")
    decomposed = unicodedata.normalize("NFKD", replaced)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    lowered = stripped.lower()
    cleaned = _NON_ALNUM_RE.sub(" ", lowered).strip()
    return cleaned


_NORMALIZED_SYNONYM_GROUPS: list[tuple[list[tuple[str, str]], set[str]]] = []
for _group in _RAW_SYNONYM_GROUPS:
    pairs = [(label, normalize_vi(label)) for label in _group]
    pairs = [(lbl, norm) for lbl, norm in pairs if norm]
    norm_set = {norm for _, norm in pairs}
    _NORMALIZED_SYNONYM_GROUPS.append((pairs, norm_set))


def _wage_variants(wage_amount: int | None) -> list[str]:
    if wage_amount is None or int(wage_amount) <= 0:
        return []
    val = int(wage_amount)
    variants = [str(val)]
    if val % 1000 == 0 and val >= 1000:
        variants.append(f"{val // 1000}k")
    if val >= 1_000_000:
        tr = val / 1_000_000.0
        tr_str = f"{tr:.1f}".rstrip("0").rstrip(".")
        variants.append(f"{tr_str}tr")
    return variants


def build_post_search_text(
    *,
    title: str | None,
    content: str | None = None,
    work_address: str | None = None,
    note: str | None = None,
    author_name: str | None = None,
    post_type: str | None = None,
    is_urgent: bool = False,
    is_guaranteed: bool = False,
    wage_amount: int | None = None,
) -> str:
    """Build normalized searchable string stored in posts.search_text for FULLTEXT ngram."""
    parts: list[str] = []
    for raw in (title, content, work_address, note, author_name):
        norm = normalize_vi(raw)
        if norm:
            parts.append(norm)

    if post_type == "hiring":
        parts.append("tuyen dung viec lam")
    elif post_type == "seeking":
        parts.append("tim viec ho so")

    if is_urgent:
        parts.append("tuyen gap hoa toc urgent")
    if is_guaranteed:
        parts.append("bao lanh thanh toan escrow")

    parts.extend(_wage_variants(wage_amount))
    return " ".join(parts).strip()


def parse_amount_targets(raw_q: str) -> list[int]:
    """Extract VND integer targets from user shorthand like 200k, 1.5tr, 500000."""
    targets: list[int] = []
    seen: set[int] = set()
    norm_raw = normalize_vi(raw_q)
    # Also run on lowercase original with đ->d so 1.5tr preserves decimal separator before stripping
    dot_preserved = (
        str(raw_q or "")
        .replace("đ", "d")
        .replace("Đ", "d")
        .lower()
    )
    for match in _AMOUNT_RE.finditer(dot_preserved):
        num_str, unit = match.group(1), (match.group(2) or "").lower()
        # Handle Vietnamese thousands dot e.g. 200.000 -> 200000
        if "." in num_str and not unit and len(num_str.split(".")[-1]) == 3:
            num_val = float(num_str.replace(".", ""))
        elif "," in num_str and not unit and len(num_str.split(",")[-1]) == 3:
            num_val = float(num_str.replace(",", ""))
        else:
            num_val = float(num_str.replace(",", "."))

        if unit in ("k", "nghin", "ngan"):
            amount = int(round(num_val * 1000))
        elif unit in ("tr", "trieu", "m"):
            amount = int(round(num_val * 1_000_000))
        elif unit in ("d", "dong", "vnd"):
            amount = int(round(num_val))
        elif num_val >= 10_000:
            amount = int(round(num_val))
        else:
            continue

        if 1_000 <= amount <= 500_000_000 and amount not in seen:
            seen.add(amount)
            targets.append(amount)

    # Also match plain numeric tokens if normalized e.g. "200 000" -> 200000
    digits_only = norm_raw.replace(" ", "")
    if digits_only.isdigit() and len(digits_only) >= 5:
        val = int(digits_only)
        if 1_000 <= val <= 500_000_000 and val not in seen:
            seen.add(val)
            targets.append(val)

    return targets[:4]


@dataclass(frozen=True)
class ParsedSearchQuery:
    raw: str
    normalized: str
    tokens: list[str]
    expanded_terms: list[str]
    expanded_labels: list[str]
    ft_boolean_query: str
    tx_types: set[str]
    tx_statuses: set[str]
    job_statuses: set[str]
    amount_targets: list[int]


def _match_map_keys(norm_q: str, tokens: list[str], mapping: dict[str, tuple[str, ...]]) -> set[str]:
    matched: set[str] = set()
    token_set = set(tokens)
    for key, phrases in mapping.items():
        for phrase in phrases:
            if (
                phrase in norm_q
                or (len(norm_q) >= 2 and phrase.startswith(norm_q))
                or any(len(tok) >= 2 and tok in phrase for tok in token_set)
            ):
                matched.add(key)
                break
    return matched


def analyze_query(raw_q: str) -> ParsedSearchQuery:
    raw_clean = (raw_q or "").strip()
    norm = normalize_vi(raw_clean)
    tokens = [t for t in norm.split(" ") if t]

    expanded_terms: list[str] = []
    expanded_labels: list[str] = []
    seen_terms: set[str] = set()
    seen_labels: set[str] = set()

    if norm:
        for pairs, _norm_set in _NORMALIZED_SYNONYM_GROUPS:
            group_hit = False
            matched_norms: set[str] = set()
            for _label, term_norm in pairs:
                if (
                    term_norm == norm
                    or f" {term_norm} " in f" {norm} "
                    or (len(norm) >= 3 and term_norm.startswith(norm))
                ):
                    group_hit = True
                    matched_norms.add(term_norm)
            if not group_hit:
                continue

            for label, term_norm in pairs:
                if term_norm in matched_norms or term_norm == norm:
                    continue
                if term_norm not in seen_terms and len(expanded_terms) < 10:
                    seen_terms.add(term_norm)
                    expanded_terms.append(term_norm)
                if label not in seen_labels and len(expanded_labels) < 5:
                    seen_labels.add(label)
                    expanded_labels.append(label)

    amount_targets = parse_amount_targets(raw_clean)

    # Build safe MySQL BOOLEAN MODE query (strip operators; tokens >= 2 chars for ngram_token_size=2)
    ft_tokens: list[str] = []
    seen_ft: set[str] = set()
    candidate_sources = [*tokens, *expanded_terms, *(str(a) for a in amount_targets)]
    for src in candidate_sources:
        for sub_tok in src.split():
            if len(sub_tok) >= 2 and sub_tok.isalnum() and sub_tok not in seen_ft:
                seen_ft.add(sub_tok)
                ft_tokens.append(sub_tok)
                if len(ft_tokens) >= 16:
                    break
        if len(ft_tokens) >= 16:
            break

    ft_boolean_query = " ".join(ft_tokens)

    tx_types = _match_map_keys(norm, tokens, _WALLET_TYPE_TERMS) if norm else set()
    tx_statuses = _match_map_keys(norm, tokens, _WALLET_STATUS_TERMS) if norm else set()
    job_statuses = _match_map_keys(norm, tokens, _JOB_STATUS_TERMS) if norm else set()

    return ParsedSearchQuery(
        raw=raw_clean,
        normalized=norm,
        tokens=tokens,
        expanded_terms=expanded_terms,
        expanded_labels=expanded_labels,
        ft_boolean_query=ft_boolean_query,
        tx_types=tx_types,
        tx_statuses=tx_statuses,
        job_statuses=job_statuses,
        amount_targets=amount_targets,
    )


def score_text_match(
    normalized_haystack: str,
    parsed: ParsedSearchQuery,
    *,
    extra_boost: float = 0.0,
) -> float:
    """Score relevance: exact phrase > original tokens > expanded synonyms."""
    if not parsed.normalized:
        return 0.0

    score = 0.0
    hay = normalized_haystack or ""

    if parsed.normalized in hay:
        score += 12.0

    if parsed.tokens:
        hits = sum(1 for tok in parsed.tokens if tok in hay)
        if hits == len(parsed.tokens):
            score += 6.0
        elif hits > 0:
            score += 3.0 * (hits / len(parsed.tokens))

    if parsed.expanded_terms:
        syn_hits = sum(1 for syn in parsed.expanded_terms if syn in hay)
        if syn_hits > 0:
            score += min(6.0, syn_hits * 2.5)

    if score > 0.0 or extra_boost > 0.0:
        score += extra_boost

    return round(score, 3)
