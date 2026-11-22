from __future__ import annotations

import unittest

from pydantic import ValidationError

from app.core.utils import validate_person_name, validate_phone_number
from app.modules.users.schemas import AdminUserUpdate, UserCreate

_VALID_CREATE = {
    "first_name": "Ana",
    "last_name": "Pérez",
    "email": "ana@example.com",
    "phone": "912345678",
    "birth_date": "1995-06-15",
    "rut": "12345678-5",
    "password": "password-123",
}


class PersonNameTests(unittest.TestCase):
    def test_valid_names_are_trimmed(self) -> None:
        self.assertEqual(validate_person_name("  María José "), "María José")
        self.assertEqual(validate_person_name("O'Higgins"), "O'Higgins")
        self.assertEqual(validate_person_name("Núñez-Ñandú"), "Núñez-Ñandú")

    def test_invalid_names_are_rejected(self) -> None:
        for value in ("A", "A" * 51, "Ana3", "Ana_", "<b>Ana</b>", "   "):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_person_name(value)


class PhoneTests(unittest.TestCase):
    def test_chilean_mobile_formats_are_normalized(self) -> None:
        for value in ("912345678", "+56912345678", "+56 9 1234 5678", "56912345678"):
            with self.subTest(value=value):
                self.assertEqual(validate_phone_number(value), "912345678")

    def test_invalid_phones_are_rejected(self) -> None:
        for value in ("812345678", "91234567", "9123456789", "abc912345678", "9-1234-5678", "+56 2 1234 5678"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_phone_number(value)

    def test_none_is_allowed(self) -> None:
        self.assertIsNone(validate_phone_number(None))


class SchemaRulesTests(unittest.TestCase):
    def test_create_applies_rules(self) -> None:
        created = UserCreate(**{**_VALID_CREATE, "first_name": "  Ana ", "phone": "+56 9 1234 5678"})
        self.assertEqual(created.first_name, "Ana")
        self.assertEqual(created.phone, "912345678")
        for field, value in (("first_name", "Ana3"), ("last_name", "X" * 51), ("phone", "abc"), ("email", "a" * 250 + "@x.cl")):
            with self.subTest(field=field), self.assertRaises(ValidationError):
                UserCreate(**{**_VALID_CREATE, field: value})

    def test_admin_update_applies_rules(self) -> None:
        with self.assertRaises(ValidationError):
            AdminUserUpdate(first_name="Ana3")
        self.assertEqual(AdminUserUpdate(last_name=" Soto ").last_name, "Soto")


if __name__ == "__main__":
    unittest.main()
