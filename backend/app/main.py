from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.core.config import settings
from app.router import (
    admin,
    auth,
    chat,
    job_requests,
    notifications,
    posts,
    search,
    uploads,
    users,
    wallet,
)
from app.services.upload_service import UPLOAD_ROOT

UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Casual Job Platform API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=UPLOAD_ROOT), name="uploads")

app.include_router(auth.router)
app.include_router(uploads.router)
app.include_router(posts.router)
app.include_router(users.router)
app.include_router(job_requests.router)
app.include_router(chat.router)
app.include_router(wallet.router)
app.include_router(notifications.router)
app.include_router(admin.router)
app.include_router(search.router)


@app.get("/")
def root_health():
    return {"status": "ok", "service": "casual-job-api"}


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "casual-job-api"}
