from urllib.parse import quote
from fastapi import HTTPException, status
from app.core.config import settings
from app.models.user import User

MOCK_PLATFORM_BANK_NAME = "MB BANK"
MOCK_PLATFORM_ACCOUNT_NO = "888812345678"
MOCK_PLATFORM_ACCOUNT_HOLDER = "CONG TY CASUAL JOB ESCROW"


def create_deposit_intent(
    *,
    tx_id: int,
    amount: int,
    user: User,
    provider_ref: str,
) -> dict:
    """
    Create a top-up payment intent via the configured gateway.

    Swap the 'payos' branch with real payOS SDK/REST checkout creation without
    changing the database schema or frontend contract.
    """
    if settings.PAYMENT_MODE == "mock":
        transfer_content = f"NAPVI {provider_ref}"
        qr_url = (
            f"https://img.vietqr.io/image/{quote(MOCK_PLATFORM_BANK_NAME)}"
            f"-{MOCK_PLATFORM_ACCOUNT_NO}-compact2.png"
            f"?amount={amount}&addInfo={quote(transfer_content)}"
            f"&accountName={quote(MOCK_PLATFORM_ACCOUNT_HOLDER)}"
        )
        return {
            "payment_mode": "mock",
            "provider_ref": provider_ref,
            "amount": amount,
            "bank_name": MOCK_PLATFORM_BANK_NAME,
            "account_number": MOCK_PLATFORM_ACCOUNT_NO,
            "account_holder": MOCK_PLATFORM_ACCOUNT_HOLDER,
            "transfer_content": transfer_content,
            "qr_url": qr_url,
            "checkout_url": None,
            "can_mock_confirm": True,
        }

    # Single integration seam for production payOS gateway
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=f"Chế độ thanh toán {settings.PAYMENT_MODE} chưa được cấu hình khóa API payOS (tx #{tx_id}, user #{user.id})",
    )
