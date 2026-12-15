from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.models.post import Comment, Post
from app.models.user import User
from app.repositories import post_repo, user_repo
from app.schemas.post import CommentCreate, PostCreate, PostUpdate


def _serialize_author(author: User, avatar_url: str | None = None) -> dict:
    return {
        "id": author.id,
        "username": author.username,
        "role": author.role,
        "trust_score": author.trust_score,
        "avatar_url": avatar_url,
    }


def _serialize_post(
    post: Post,
    author: User,
    *,
    author_avatar_url: str | None = None,
    my_reaction: str | None = None,
    is_saved: bool = False,
    my_request: tuple[int, str, str] | None = None,
    accepted_workers_count: int = 0,
    standby_workers_count: int = 0,
) -> dict:
    return {
        "id": post.id,
        "user_id": post.user_id,
        "post_type": post.post_type,
        "status": post.status,
        "title": post.title,
        "content": post.content,
        "image_urls": post.image_urls if isinstance(post.image_urls, list) else None,
        "wage_amount": post.wage_amount,
        "wage_unit": post.wage_unit,
        "max_workers": post.max_workers,
        "backup_slots": post.backup_slots,
        "is_guaranteed": post.is_guaranteed,
        "is_urgent": post.is_urgent,
        "urgent_bonus": post.urgent_bonus,
        "work_address": post.work_address,
        "lat": post.lat,
        "lng": post.lng,
        "start_time": post.start_time,
        "end_time": post.end_time,
        "note": post.note,
        "reaction_count": post.reaction_count,
        "comment_count": post.comment_count,
        "my_reaction": my_reaction,
        "is_saved": is_saved,
        "my_request_id": my_request[0] if my_request else None,
        "my_request_status": my_request[1] if my_request else None,
        "my_request_type": my_request[2] if my_request else None,
        "accepted_workers_count": accepted_workers_count,
        "standby_workers_count": standby_workers_count,
        "created_at": post.created_at,
        "author": _serialize_author(author, author_avatar_url),
    }


def _serialize_posts_with_flags(
    db: Session, rows: list[tuple[Post, User, str | None]], current_user_id: int
) -> list[dict]:
    post_ids = [post.id for post, _, _ in rows]
    reaction_map, saved_set = post_repo.get_user_post_flags(
        db, user_id=current_user_id, post_ids=post_ids
    )
    accepted_map, standby_map, my_req_map = post_repo.get_post_request_summaries(
        db, user_id=current_user_id, post_ids=post_ids
    )
    return [
        _serialize_post(
            post,
            author,
            author_avatar_url=avatar_url,
            my_reaction=reaction_map.get(post.id),
            is_saved=post.id in saved_set,
            my_request=my_req_map.get(post.id),
            accepted_workers_count=accepted_map.get(post.id, 0),
            standby_workers_count=standby_map.get(post.id, 0),
        )
        for post, author, avatar_url in rows
    ]


def _serialize_comment(
    comment: Comment,
    author: User,
    *,
    author_avatar_url: str | None = None,
    reply_to_username: str | None = None,
) -> dict:
    return {
        "id": comment.id,
        "post_id": comment.post_id,
        "user_id": comment.user_id,
        "parent_id": comment.parent_id,
        "reply_to_user_id": comment.reply_to_user_id,
        "reply_to_username": reply_to_username,
        "content": comment.content,
        "created_at": comment.created_at,
        "author": _serialize_author(author, author_avatar_url),
    }


def create_post(db: Session, current_user: User, post_in: PostCreate) -> dict:
    # shortcut: kiểm tra số dư ví ký quỹ cho is_guaranteed sẽ nối khi dựng module Wallet
    post = post_repo.create_post(db, user_id=current_user.id, post_in=post_in)
    detail = user_repo.get_detail_by_user_id(db, current_user.id)
    return _serialize_post(
        post,
        current_user,
        author_avatar_url=detail.avatar_url if detail else None,
    )


def list_posts(
    db: Session,
    *,
    current_user_id: int,
    post_type: str | None = None,
    is_urgent: bool | None = None,
    limit: int = 20,
    offset: int = 0,
) -> list[dict]:
    rows = post_repo.list_open_posts(
        db,
        post_type=post_type,
        is_urgent=is_urgent,
        limit=limit,
        offset=offset,
    )
    return _serialize_posts_with_flags(db, rows, current_user_id)


def list_saved_posts(
    db: Session,
    *,
    current_user_id: int,
    limit: int = 20,
    offset: int = 0,
) -> list[dict]:
    rows = post_repo.list_saved_posts(
        db, user_id=current_user_id, limit=limit, offset=offset
    )
    return _serialize_posts_with_flags(db, rows, current_user_id)


def toggle_reaction(
    db: Session, *, post_id: int, current_user: User, emoji_type: str
) -> dict:
    result = post_repo.toggle_post_reaction(
        db, post_id=post_id, user_id=current_user.id, emoji_type=emoji_type
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại",
        )
    my_reaction, reaction_count = result
    return {
        "post_id": post_id,
        "my_reaction": my_reaction,
        "reaction_count": reaction_count,
    }


def toggle_save(db: Session, *, post_id: int, current_user: User) -> dict:
    is_saved = post_repo.toggle_saved_post(
        db, post_id=post_id, user_id=current_user.id
    )
    if is_saved is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại",
        )
    return {"post_id": post_id, "is_saved": is_saved}


def list_comments(
    db: Session, *, post_id: int, limit: int = 50, offset: int = 0
) -> list[dict]:
    post = post_repo.get_active_post(db, post_id)
    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại",
        )
    rows = post_repo.list_post_comments(
        db, post_id=post_id, limit=limit, offset=offset
    )
    return [
        _serialize_comment(
            comment,
            author,
            author_avatar_url=avatar_url,
            reply_to_username=reply_to_username,
        )
        for comment, author, avatar_url, reply_to_username in rows
    ]


def create_comment(
    db: Session, *, post_id: int, current_user: User, comment_in: CommentCreate
) -> dict:
    try:
        comment, reply_to_username = post_repo.create_comment(
            db,
            post_id=post_id,
            user_id=current_user.id,
            content=comment_in.content,
            parent_id=comment_in.parent_id,
        )
    except LookupError as exc:
        msg = (
            "Bình luận cần trả lời không tồn tại"
            if str(exc) == "PARENT_NOT_FOUND"
            else "Bài đăng không tồn tại"
        )
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=msg)
    detail = user_repo.get_detail_by_user_id(db, current_user.id)
    return _serialize_comment(
        comment,
        current_user,
        author_avatar_url=detail.avatar_url if detail else None,
        reply_to_username=reply_to_username,
    )


def delete_comment(
    db: Session, *, post_id: int, comment_id: int, current_user: User
) -> dict:
    try:
        comment_count = post_repo.soft_delete_comment(
            db,
            post_id=post_id,
            comment_id=comment_id,
            user_id=current_user.id,
            is_admin=(current_user.role == "admin"),
        )
    except LookupError as exc:
        msg = (
            "Bình luận không tồn tại"
            if str(exc) == "COMMENT_NOT_FOUND"
            else "Bài đăng không tồn tại"
        )
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=msg)
    except PermissionError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xóa bình luận này",
        )
    return {"comment_id": comment_id, "comment_count": comment_count}


def update_post(
    db: Session, *, post_id: int, current_user: User, post_in: PostUpdate
) -> dict:
    # shortcut: kiểm tra số dư ví ký quỹ khi bật is_guaranteed sẽ nối khi dựng module Wallet
    try:
        post = post_repo.update_post(
            db, post_id=post_id, user_id=current_user.id, post_in=post_in
        )
    except LookupError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại",
        )
    except PermissionError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền sửa bài đăng này",
        )

    reaction_map, saved_set = post_repo.get_user_post_flags(
        db, user_id=current_user.id, post_ids=[post.id]
    )
    accepted_map, standby_map, my_req_map = post_repo.get_post_request_summaries(
        db, user_id=current_user.id, post_ids=[post.id]
    )
    detail = user_repo.get_detail_by_user_id(db, current_user.id)
    return _serialize_post(
        post,
        current_user,
        author_avatar_url=detail.avatar_url if detail else None,
        my_reaction=reaction_map.get(post.id),
        is_saved=post.id in saved_set,
        my_request=my_req_map.get(post.id),
        accepted_workers_count=accepted_map.get(post.id, 0),
        standby_workers_count=standby_map.get(post.id, 0),
    )


def delete_post(db: Session, *, post_id: int, current_user: User) -> None:
    try:
        post_repo.soft_delete_post(db, post_id=post_id, user_id=current_user.id)
    except LookupError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại",
        )
    except PermissionError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xóa bài đăng này",
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể xóa bài đăng đang có người nhận việc",
        )
