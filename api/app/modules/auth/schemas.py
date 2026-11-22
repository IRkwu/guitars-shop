from pydantic import BaseModel, EmailStr, Field

from app.core.roles import UserRole


class SessionCreate(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)


class SessionUser(BaseModel):
    id: int
    first_name: str
    last_name: str
    role: UserRole
    is_admin: bool


class SessionRead(BaseModel):
    user: SessionUser
    csrf_token: str
