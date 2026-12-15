from datetime import datetime
from sqlalchemy.orm import Session
from app.database.session import utc_now
from app.models.user import RefreshToken


def create_refresh_token(
    db: Session, *, user_id: int, token_hash: str, expires_at: datetime, commit: bool = True
) -> RefreshToken:
    row = RefreshToken(
        user_id=user_id,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(row)
    if commit:
        db.commit()
        db.refresh(row)
    return row


def get_by_hash(
    db: Session, token_hash: str, *, for_update: bool = False
) -> RefreshToken | None:
    query = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_active_by_hash(db: Session, token_hash: str) -> RefreshToken | None:
    now = utc_now()
    return (
        db.query(RefreshToken)
        .filter(
            RefreshToken.token_hash == token_hash,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .first()
    )


def revoke_token(db: Session, row: RefreshToken, commit: bool = True) -> None:
    if row.revoked_at is None:
        row.revoked_at = utc_now()
    if commit:
        db.commit()


def revoke_all_for_user(db: Session, user_id: int, commit: bool = True) -> None:
    now = utc_now()
    (
        db.query(RefreshToken)
        .filter(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .update({"revoked_at": now}, synchronize_session=False)
    )
    if commit:
        db.commit()


def list_active_for_user(
    db: Session, user_id: int, limit: int = 10
) -> list[RefreshToken]:
    now = utc_now()
    return (
        db.query(RefreshToken)
        .filter(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .order_by(RefreshToken.created_at.desc(), RefreshToken.id.desc())
        .limit(limit)
        .all()
    )


def revoke_other_for_user(
    db: Session,
    user_id: int,
    *,
    keep_token_hash: str | None = None,
    commit: bool = True,
) -> int:
    now = utc_now()
    query = db.query(RefreshToken).filter(
        RefreshToken.user_id == user_id,
        RefreshToken.revoked_at.is_(None),
    )
    if keep_token_hash:
        query = query.filter(RefreshToken.token_hash != keep_token_hash)
    updated = query.update({"revoked_at": now}, synchronize_session=False)
    if commit:
        db.commit()
    return int(updated)
