import unittest

from sqlalchemy import CheckConstraint, select
from sqlalchemy.dialects import postgresql

from app.core.roles import UserRole, can_manage_catalog
from app.models import (  # noqa: F401
    address,
    component,
    component_detail,
    custom_guitar,
    order,
    order_detail,
    review,
    shipment,
    shipment_detail,
    wishlist,
)
from app.models.user import User


class UserRoleSchemaTests(unittest.TestCase):
    def test_closed_role_values_reject_owner(self):
        self.assertEqual(
            {role.value for role in UserRole},
            {"user", "catalog_manager", "admin"},
        )
        with self.assertRaises(ValueError):
            UserRole("owner")
        self.assertFalse(can_manage_catalog("owner"))

    def test_catalog_manager_is_not_admin(self):
        user = User(role=UserRole.CATALOG_MANAGER.value)
        self.assertFalse(user.is_admin)
        self.assertTrue(can_manage_catalog(user.role))

    def test_legacy_constructor_assigns_canonical_role(self):
        user = User(is_admin=True)
        self.assertEqual(user.role, "admin")
        user.is_admin = False
        self.assertEqual(user.role, "user")

    def test_admin_filter_uses_role_column(self):
        sql = str(
            select(User.id)
            .where(User.is_admin.is_(True))
            .compile(dialect=postgresql.dialect())
        )
        self.assertIn("users.role", sql)
        self.assertNotIn("users.is_admin", sql)

    def test_role_is_the_only_persisted_administrator_state(self):
        self.assertIn("role", User.__table__.c)
        self.assertNotIn("is_admin", User.__table__.c)
        role_column = User.__table__.c.role
        self.assertEqual(role_column.type.length, 24)
        self.assertFalse(role_column.nullable)
        self.assertEqual(role_column.default.arg, "user")
        self.assertEqual(role_column.server_default.arg, "user")
        role_checks = [
            constraint
            for constraint in User.__table__.constraints
            if isinstance(constraint, CheckConstraint)
            and constraint.name == "ck_users_role"
        ]
        self.assertEqual(len(role_checks), 1)
        self.assertEqual(
            str(role_checks[0].sqltext),
            "role IN ('user','catalog_manager','admin')",
        )


if __name__ == "__main__":
    unittest.main()
