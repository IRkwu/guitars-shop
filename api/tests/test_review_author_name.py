from __future__ import annotations

import unittest

from app.modules.reviews.repository import _author_display_name


class ReviewAuthorNameTests(unittest.TestCase):
    def test_only_first_name_is_public(self) -> None:
        self.assertEqual(_author_display_name("Ada", "Lovelace"), "Ada")
        self.assertEqual(_author_display_name("  Ada  ", "Lovelace"), "Ada")

    def test_fallback_is_kept(self) -> None:
        self.assertEqual(_author_display_name(None, "Lovelace"), "Customer")
        self.assertEqual(_author_display_name("   ", "Lovelace"), "Customer")


if __name__ == "__main__":
    unittest.main()
