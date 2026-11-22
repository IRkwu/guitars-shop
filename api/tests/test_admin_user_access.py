from __future__ import annotations

import unittest
from datetime import date
from unittest.mock import patch

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.core.errors import (
    ConflictError,
    PermissionDeniedError,
    ResourceNotFoundError,
)
from app.core.roles import UserRole
from app.modules.auth.schemas import SessionUser
from app.modules.auth.service import to_session_user
from app.modules.users import service
from app.modules.users.admin_access import ensure_admin_remains
from app.modules.users.schemas import (
    AdminUserCreate,
    AdminUserUpdate,
    UserCreate,
    UserUpdate,
)


class _FakeUser:
    def __init__(
        self,
        user_id: int,
        *,
        role: str,
        is_active: bool,
    ) -> None:
        self.id = user_id
        self.rut = "12345678-5"
        self.first_name = f"User{user_id}"
        self.last_name = "Example"
        self.email = f"user{user_id}@example.com"
        self.hashed_password = "stored-hash"
        self.phone = "123456789"
        self.birth_date = "1990-01-01"
        self.role = role
        self.is_active = is_active

    @property
    def is_admin(self) -> bool:
        return self.role == UserRole.ADMIN.value


def _user(
    user_id: int,
    *,
    role: str = UserRole.ADMIN.value,
    is_active: bool = True,
) -> _FakeUser:
    return _FakeUser(
        user_id,
        role=role,
        is_active=is_active,
    )


def _admin_create(**overrides: object) -> AdminUserCreate:
    values: dict[str, object] = {
        "first_name": "Ada",
        "last_name": "Lovelace",
        "email": "ada@example.com",
        "phone": "912345678",
        "birth_date": date(1990, 1, 1),
        "rut": "12345678-5",
        "password": "password-123",
        "role": UserRole.CATALOG_MANAGER.value,
    }
    if "is_admin" in overrides and "role" not in overrides:
        values.pop("role")
    values.update(overrides)
    return AdminUserCreate(**values)


class _SpySession:
    def __init__(
        self,
        events: list[str],
        shared_lock: _SharedAdvisoryLock | None = None,
    ) -> None:
        self.events = events
        self.shared_lock = shared_lock
        self.lock_parameters: dict[str, int] | None = None

    def execute(self, statement: object, parameters: dict[str, int]) -> None:
        if self.shared_lock is None:
            self.events.append("lock")
        else:
            self.shared_lock.acquire(parameters)
        self.lock_parameters = parameters
        self.statement = str(statement)

    def commit(self) -> None:
        self.events.append("commit")

    def rollback(self) -> None:
        self.events.append("rollback")


class _SharedAdvisoryLock:
    def __init__(self, events: list[str]) -> None:
        self.events = events
        self.keys: list[tuple[int, int]] = []

    def acquire(self, parameters: dict[str, int]) -> None:
        self.events.append("lock")
        self.keys.append((parameters["class_id"], parameters["object_id"]))


class _SecurityStub:
    def hash_password(self, password: str) -> str:
        return f"hash:{password}"


class AdminUserSchemaTests(unittest.TestCase):
    def test_admin_patch_accepts_closed_role_and_normalizes_legacy_flag(self) -> None:
        patch = AdminUserUpdate(role="catalog_manager")
        self.assertEqual(patch.role, UserRole.CATALOG_MANAGER)
        self.assertEqual(AdminUserUpdate(is_admin=False).role, UserRole.USER)
        self.assertEqual(AdminUserUpdate(is_admin=True).role, UserRole.ADMIN)

    def test_admin_role_input_rejects_unknown_null_and_ambiguous_values(self) -> None:
        for payload in (
            {"role": "owner"},
            {"role": None},
            {"role": "admin", "is_admin": True},
            {"is_admin": None},
            {"unknown": "value"},
        ):
            with self.subTest(payload=payload), self.assertRaises(ValidationError):
                AdminUserUpdate(**payload)

    def test_registration_and_customer_profile_reject_privileged_fields(self) -> None:
        registration = {
            "first_name": "Ada",
            "last_name": "Lovelace",
            "email": "ada@example.com",
            "phone": "912345678",
            "birth_date": date(1990, 1, 1),
            "rut": "12345678-5",
            "password": "password-123",
        }
        with self.assertRaises(ValidationError):
            UserCreate(**registration, role="admin")
        with self.assertRaises(ValidationError):
            UserUpdate(first_name="Augusta", role="admin")
        with self.assertRaises(ValidationError):
            UserUpdate(first_name="Augusta", is_admin=True)

    def test_admin_create_accepts_role_or_legacy_flag_but_not_both(self) -> None:
        self.assertEqual(_admin_create(role="catalog_manager").role, UserRole.CATALOG_MANAGER)
        self.assertEqual(_admin_create(is_admin=True).role, UserRole.ADMIN)
        self.assertEqual(_admin_create(is_admin=False).role, UserRole.USER)
        default_values = {
            "first_name": "Ada",
            "last_name": "Lovelace",
            "email": "ada@example.com",
            "phone": "912345678",
            "birth_date": date(1990, 1, 1),
            "rut": "12345678-5",
            "password": "password-123",
        }
        self.assertEqual(AdminUserCreate(**default_values).role, UserRole.USER)
        with self.assertRaises(ValidationError):
            _admin_create(role="admin", is_admin=True)
        with self.assertRaises(ValidationError):
            _admin_create(role=None)
        with self.assertRaises(ValidationError):
            _admin_create(is_admin=None)

    def test_session_and_admin_dtos_keep_legacy_flag_derived_from_role(self) -> None:
        manager = _user(1, role=UserRole.CATALOG_MANAGER.value)
        admin = _user(2, role=UserRole.ADMIN.value)
        session_manager: SessionUser = to_session_user(manager)  # type: ignore[arg-type]
        session_admin = to_session_user(admin)  # type: ignore[arg-type]
        read_manager = service._to_user_read(manager)  # type: ignore[arg-type]
        admin_read = service._to_admin_user_read(admin)  # type: ignore[arg-type]
        self.assertEqual(session_manager.role, UserRole.CATALOG_MANAGER)
        self.assertFalse(session_manager.is_admin)
        self.assertEqual(session_admin.role, UserRole.ADMIN)
        self.assertTrue(session_admin.is_admin)
        self.assertEqual(read_manager.role, UserRole.CATALOG_MANAGER)
        self.assertEqual(admin_read.role, UserRole.ADMIN)
        self.assertTrue(admin_read.is_admin)


class AdminAccessGuardTests(unittest.TestCase):
    def test_last_active_admin_cannot_be_demoted_or_deactivated(self) -> None:
        active_admin = _user(1)
        for next_role, next_active in (
            (UserRole.CATALOG_MANAGER.value, True),
            (UserRole.ADMIN.value, False),
        ):
            with self.subTest(next_role=next_role, next_active=next_active):
                with self.assertRaises(ConflictError) as raised:
                    ensure_admin_remains(active_admin, next_role, next_active, 1)
                self.assertEqual(
                    raised.exception.details,
                    {"field": "role", "reason": "last_active_admin"},
                )

    def test_guard_allows_removing_one_of_two_and_reactivating_manager(self) -> None:
        ensure_admin_remains(
            _user(1),
            UserRole.CATALOG_MANAGER.value,
            True,
            2,
        )
        ensure_admin_remains(
            _user(3, role=UserRole.CATALOG_MANAGER.value, is_active=False),
            UserRole.CATALOG_MANAGER.value,
            True,
            1,
        )


class AdminUserTransactionTests(unittest.TestCase):
    def _patch_user_repo(
        self,
        *,
        events: list[str],
        users: dict[int, _FakeUser],
        active_admin_count: int,
    ) -> tuple[object, object, object]:
        def get_user_by_id(
            _db: object,
            user_id: int,
            *,
            populate_existing: bool = False,
        ) -> _FakeUser | None:
            self.assertTrue(populate_existing)
            events.append("actor_fresh" if user_id == 1 else "target_fresh")
            return users.get(user_id)

        def count_active_admins(_db: object) -> int:
            events.append("count")
            return active_admin_count

        def update_user_fields(
            _db: object,
            *,
            user_id: int,
            values: dict[str, object],
        ) -> _FakeUser | None:
            events.append("write")
            target = users.get(user_id)
            if target is not None:
                for key, value in values.items():
                    setattr(target, key, value)
            return target

        patches = (
            patch.object(service.user_repo, "get_user_by_id", side_effect=get_user_by_id),
            patch.object(service.user_repo, "count_active_admins", side_effect=count_active_admins),
            patch.object(service.user_repo, "update_user_fields", side_effect=update_user_fields),
        )
        for patcher in patches:
            patcher.start()
            self.addCleanup(patcher.stop)
        return patches

    def test_patch_order_is_lock_fresh_actor_fresh_target_count_write_commit(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=2,
        )
        db = _SpySession(events)

        updated = service.update_admin_user(
            db,  # type: ignore[arg-type]
            acting_admin_id=actor.id,
            user_id=target.id,
            user=AdminUserUpdate(role="catalog_manager"),
            security=_SecurityStub(),  # type: ignore[arg-type]
        )

        self.assertEqual(
            events,
            ["lock", "actor_fresh", "target_fresh", "count", "write", "commit"],
        )
        self.assertEqual(db.lock_parameters, {"class_id": 20261009, "object_id": 1})
        self.assertIn("pg_advisory_xact_lock", db.statement)
        self.assertEqual(updated.role, UserRole.CATALOG_MANAGER)
        self.assertFalse(updated.is_admin)

    def test_final_admin_failure_rolls_back_without_writing(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=1,
        )
        db = _SpySession(events)

        with self.assertRaises(ConflictError):
            service.update_admin_user(
                db,  # type: ignore[arg-type]
                acting_admin_id=actor.id,
                user_id=target.id,
                user=AdminUserUpdate(role="user"),
                security=_SecurityStub(),  # type: ignore[arg-type]
            )

        self.assertEqual(events, ["lock", "actor_fresh", "target_fresh", "count", "rollback"])

    def test_unique_constraint_failure_rolls_back_through_existing_write_runner(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2, role=UserRole.USER.value)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=1,
        )

        def fail_flush(*args: object, **kwargs: object) -> None:
            events.append("write")
            raise IntegrityError("UPDATE users", {}, RuntimeError("duplicate"))

        with patch.object(service.user_repo, "update_user_fields", side_effect=fail_flush):
            with self.assertRaises(ConflictError):
                service.update_admin_user(
                    _SpySession(events),  # type: ignore[arg-type]
                    acting_admin_id=actor.id,
                    user_id=target.id,
                    user=AdminUserUpdate(first_name="Changed"),
                    security=_SecurityStub(),  # type: ignore[arg-type]
                )

        self.assertEqual(
            events,
            ["lock", "actor_fresh", "target_fresh", "count", "write", "rollback"],
        )

    def test_actor_degraded_before_lock_acquisition_is_denied(self) -> None:
        events: list[str] = []
        actor = _user(1, role=UserRole.CATALOG_MANAGER.value)
        target = _user(2)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=2,
        )
        db = _SpySession(events)

        with self.assertRaises(PermissionDeniedError):
            service.update_admin_user(
                db,  # type: ignore[arg-type]
                acting_admin_id=actor.id,
                user_id=target.id,
                user=AdminUserUpdate(first_name="Changed"),
                security=_SecurityStub(),  # type: ignore[arg-type]
            )

        self.assertEqual(events, ["lock", "actor_fresh", "rollback"])
        self.assertEqual(target.first_name, "User2")

    def test_self_modification_and_missing_target_roll_back(self) -> None:
        for missing in (False, True):
            with self.subTest(missing=missing):
                events: list[str] = []
                actor = _user(1)
                users = {1: actor} if missing else {1: actor}
                target_id = 2 if missing else 1
                lookup_count = [0]

                def get_user_by_id(
                    _db: object,
                    user_id: int,
                    *,
                    populate_existing: bool = False,
                    event_log: list[str] = events,
                    user_map: dict[int, _FakeUser] = users,
                    lookup_counter: list[int] = lookup_count,
                ) -> _FakeUser | None:
                    self.assertTrue(populate_existing)
                    lookup_counter[0] += 1
                    event_log.append("actor_fresh" if lookup_counter[0] == 1 else "target_fresh")
                    return user_map.get(user_id)

                with (
                    patch.object(service.user_repo, "get_user_by_id", side_effect=get_user_by_id),
                    patch.object(
                        service.user_repo,
                        "count_active_admins",
                        side_effect=lambda _db, event_log=events: event_log.append("count") or 1,
                    ),
                ):
                    db = _SpySession(events)
                    expected = ResourceNotFoundError if missing else ConflictError
                    with self.assertRaises(expected):
                        service.update_admin_user(
                            db,  # type: ignore[arg-type]
                            acting_admin_id=actor.id,
                            user_id=target_id,
                            user=AdminUserUpdate(first_name="Changed"),
                            security=_SecurityStub(),  # type: ignore[arg-type]
                        )
                expected_events = ["lock", "actor_fresh", "target_fresh", "rollback"]
                self.assertEqual(events, expected_events)

    def test_reactivation_preserves_existing_manager_role_and_password(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2, role=UserRole.CATALOG_MANAGER.value, is_active=False)
        captured_values: dict[str, object] = {}

        def update_user_fields(
            _db: object,
            *,
            user_id: int,
            values: dict[str, object],
        ) -> _FakeUser:
            events.append("write")
            captured_values.update(values)
            target.is_active = bool(values["is_active"])
            return target

        with (
            patch.object(
                service.user_repo,
                "get_user_by_id",
                side_effect=lambda _db, user_id, *, populate_existing=False: (
                    events.append("actor_fresh" if user_id == 1 else "target_fresh")
                    or (actor if user_id == 1 else target)
                ),
            ),
            patch.object(
                service.user_repo,
                "count_active_admins",
                side_effect=lambda _db: events.append("count") or 1,
            ),
            patch.object(service.user_repo, "update_user_fields", side_effect=update_user_fields),
        ):
            result = service.update_admin_user(
                _SpySession(events),  # type: ignore[arg-type]
                acting_admin_id=actor.id,
                user_id=target.id,
                user=AdminUserUpdate(is_active=True),
                security=_SecurityStub(),  # type: ignore[arg-type]
            )

        self.assertEqual(captured_values, {"is_active": True})
        self.assertEqual(result.role, UserRole.CATALOG_MANAGER)
        self.assertEqual(target.hashed_password, "stored-hash")
        self.assertTrue(result.is_active)

    def test_self_deletion_and_missing_target_roll_back(self) -> None:
        for missing in (False, True):
            with self.subTest(missing=missing):
                events: list[str] = []
                actor = _user(1)
                target_id = 2 if missing else actor.id
                lookup_count = [0]

                def get_user_by_id(
                    _db: object,
                    user_id: int,
                    *,
                    populate_existing: bool = False,
                    event_log: list[str] = events,
                    current_actor: _FakeUser = actor,
                    lookup_counter: list[int] = lookup_count,
                ) -> _FakeUser | None:
                    self.assertTrue(populate_existing)
                    lookup_counter[0] += 1
                    event_log.append("actor_fresh" if lookup_counter[0] == 1 else "target_fresh")
                    return current_actor if user_id == current_actor.id else None

                with (
                    patch.object(service.user_repo, "get_user_by_id", side_effect=get_user_by_id),
                    patch.object(
                        service.user_repo,
                        "count_active_admins",
                        side_effect=lambda _db, event_log=events: event_log.append("count") or 1,
                    ),
                    patch.object(
                        service.user_repo,
                        "update_user_fields",
                        side_effect=lambda *args, event_log=events, **kwargs: event_log.append("write"),
                    ),
                ):
                    db = _SpySession(events)
                    expected = ResourceNotFoundError if missing else ConflictError
                    with self.assertRaises(expected):
                        service.deactivate_admin_user(
                            db,  # type: ignore[arg-type]
                            acting_admin_id=actor.id,
                            user_id=target_id,
                        )

                self.assertEqual(
                    events,
                    ["lock", "actor_fresh", "target_fresh", "rollback"],
                )

    def test_delete_of_last_active_admin_rolls_back_without_write(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=1,
        )

        with self.assertRaises(ConflictError):
            service.deactivate_admin_user(
                _SpySession(events),  # type: ignore[arg-type]
                acting_admin_id=actor.id,
                user_id=target.id,
            )

        self.assertEqual(
            events,
            ["lock", "actor_fresh", "target_fresh", "count", "rollback"],
        )

    def test_delete_of_one_of_two_active_admins_commits_in_same_transaction(self) -> None:
        events: list[str] = []
        actor = _user(1)
        target = _user(2)
        self._patch_user_repo(
            events=events,
            users={1: actor, 2: target},
            active_admin_count=2,
        )

        service.deactivate_admin_user(
            _SpySession(events),  # type: ignore[arg-type]
            acting_admin_id=actor.id,
            user_id=target.id,
        )

        self.assertEqual(
            events,
            ["lock", "actor_fresh", "target_fresh", "count", "write", "commit"],
        )
        self.assertFalse(target.is_active)

    def test_admin_creation_rechecks_actor_inside_shared_lock(self) -> None:
        events: list[str] = []
        actor = _user(1)
        created = _user(3, role=UserRole.CATALOG_MANAGER.value)

        with (
            patch.object(
                service.user_repo,
                "get_user_by_id",
                side_effect=lambda _db, user_id, *, populate_existing=False: (
                    events.append("actor_fresh")
                    or actor
                ),
            ),
            patch.object(
                service.user_repo,
                "count_active_admins",
                side_effect=lambda _db: events.append("count") or 1,
            ),
            patch.object(
                service.user_repo,
                "create_user_by_admin",
                side_effect=lambda **kwargs: events.append("write") or created,
            ) as create_user,
            patch.object(
                service,
                "_ensure_unique_user_fields",
                side_effect=lambda *args, **kwargs: events.append("unique"),
            ),
        ):
            db = _SpySession(events)
            service.create_admin_user(
                db,  # type: ignore[arg-type]
                user=_admin_create(),
                security=_SecurityStub(),  # type: ignore[arg-type]
                acting_admin_id=actor.id,
            )

        self.assertEqual(
            events,
            ["lock", "actor_fresh", "count", "unique", "write", "commit"],
        )
        self.assertEqual(create_user.call_args.kwargs["role"], UserRole.CATALOG_MANAGER.value)

    def test_fake_serialized_mutations_recheck_the_second_actor(self) -> None:
        events: list[str] = []
        shared_lock = _SharedAdvisoryLock(events)
        state = {1: _user(1), 2: _user(2)}

        def get_user_by_id(
            _db: object,
            user_id: int,
            *,
            populate_existing: bool = False,
        ) -> _FakeUser | None:
            self.assertTrue(populate_existing)
            events.append(f"fresh:{user_id}")
            return state.get(user_id)

        def active_admin_count(_db: object) -> int:
            events.append("count")
            return sum(user.role == UserRole.ADMIN.value and user.is_active for user in state.values())

        def update_user_fields(
            _db: object,
            *,
            user_id: int,
            values: dict[str, object],
        ) -> _FakeUser:
            events.append(f"write:{user_id}")
            for field, value in values.items():
                setattr(state[user_id], field, value)
            return state[user_id]

        with (
            patch.object(service.user_repo, "get_user_by_id", side_effect=get_user_by_id),
            patch.object(service.user_repo, "count_active_admins", side_effect=active_admin_count),
            patch.object(service.user_repo, "update_user_fields", side_effect=update_user_fields),
        ):
            first_db = _SpySession(events, shared_lock)
            service.update_admin_user(
                first_db,  # type: ignore[arg-type]
                acting_admin_id=1,
                user_id=2,
                user=AdminUserUpdate(role="catalog_manager"),
                security=_SecurityStub(),  # type: ignore[arg-type]
            )
            second_db = _SpySession(events, shared_lock)
            with self.assertRaises(PermissionDeniedError):
                service.update_admin_user(
                    second_db,  # type: ignore[arg-type]
                    acting_admin_id=2,
                    user_id=1,
                    user=AdminUserUpdate(role="catalog_manager"),
                    security=_SecurityStub(),  # type: ignore[arg-type]
                )

        self.assertEqual(state[2].role, UserRole.CATALOG_MANAGER.value)
        self.assertEqual(state[1].role, UserRole.ADMIN.value)
        self.assertIn("fresh:2", events)
        self.assertIn("write:2", events)
        self.assertEqual(events.count("write:1"), 0)
        self.assertEqual(shared_lock.keys, [(20261009, 1), (20261009, 1)])


if __name__ == "__main__":
    unittest.main()
