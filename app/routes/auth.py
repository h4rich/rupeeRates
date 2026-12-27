from __future__ import annotations

from fastapi import APIRouter, Request, status
from pydantic import BaseModel, Field

from app.core.security import create_access_token, decode_access_token, hash_password, verify_password
from app.exceptions import AppError

router = APIRouter(tags=["Auth & Preferences"])


def get_optional_user_id(request: Request) -> int | None:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    token = auth.split(" ", 1)[1].strip()
    payload = decode_access_token(token, request.app.state.settings.jwt_secret)
    if not payload:
        return None
    try:
        return int(payload["sub"])
    except (KeyError, ValueError, TypeError):
        return None


def require_user_id(request: Request) -> int:
    uid = get_optional_user_id(request)
    if uid is None:
        raise AppError("Authentication required. Please sign in.", status_code=401, code="UNAUTHORIZED")
    return uid


class RegisterBody(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)


class LoginBody(BaseModel):
    email: str
    password: str


class PreferencesBody(BaseModel):
    base_currency: str | None = Field(default=None, min_length=3, max_length=3)
    theme: str | None = Field(default=None, pattern="^(light|dark)$")
    decimal_precision: int | None = Field(default=None, ge=2, le=6)


@router.post("/api/auth/register", status_code=status.HTTP_201_CREATED, summary="Create an account")
async def register(request: Request, body: RegisterBody) -> dict:
    if "@" not in body.email or "." not in body.email.split("@")[-1]:
        raise AppError("Please enter a valid email address.", status_code=400, code="INVALID_EMAIL")
    repo = request.app.state.repo
    settings = request.app.state.settings
    user = repo.create_user(body.email, body.full_name, hash_password(body.password))
    token = create_access_token(str(user["id"]), settings.jwt_secret, settings.jwt_ttl_hours)
    return {"success": True, "data": {"user": user, "access_token": token, "token_type": "bearer"}}


@router.post("/api/auth/login", summary="Sign in with email and password")
async def login(request: Request, body: LoginBody) -> dict:
    repo = request.app.state.repo
    settings = request.app.state.settings
    user_row = repo.get_user_by_email(body.email)
    if user_row is None or not verify_password(body.password, user_row.password_hash):
        raise AppError("Invalid email or password.", status_code=401, code="INVALID_CREDENTIALS")
    token = create_access_token(str(user_row.id), settings.jwt_secret, settings.jwt_ttl_hours)
    return {
        "success": True,
        "data": {
            "user": {
                "id": user_row.id,
                "email": user_row.email,
                "full_name": user_row.full_name,
                "created_at": user_row.created_at.isoformat(),
            },
            "access_token": token,
            "token_type": "bearer",
        },
    }


@router.get("/api/auth/me", summary="Get current authenticated user profile")
async def me(request: Request) -> dict:
    uid = require_user_id(request)
    user = request.app.state.repo.get_user_by_id(uid)
    if user is None:
        raise AppError("User account not found.", status_code=404, code="USER_NOT_FOUND")
    return {"success": True, "data": user}


@router.get("/api/preferences", summary="Get saved user preferences")
async def get_preferences(request: Request) -> dict:
    uid = require_user_id(request)
    prefs = request.app.state.repo.get_preferences(uid)
    return {"success": True, "data": prefs}


@router.put("/api/preferences", summary="Update saved user preferences")
async def update_preferences(request: Request, body: PreferencesBody) -> dict:
    uid = require_user_id(request)
    service = request.app.state.frankfurter
    base = await service.validate_currency(body.base_currency, "base") if body.base_currency else None
    prefs = request.app.state.repo.update_preferences(
        uid,
        base_currency=base,
        theme=body.theme,
        decimal_precision=body.decimal_precision,
    )
    return {"success": True, "data": prefs}
