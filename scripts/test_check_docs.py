import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check_docs


class LocalLinkTests(unittest.TestCase):
    def test_ignored_worktrees_and_generated_directories_are_not_checked(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "README.md").write_text("[ok](target.txt)", encoding="utf-8")
            (root / "target.txt").touch()
            for name in (".worktrees", ".git", "node_modules", "dist", "target"):
                directory = root / name
                directory.mkdir()
                (directory / "unrelated.md").write_text(
                    "[broken](missing.txt)", encoding="utf-8"
                )
            with patch.object(check_docs, "ROOT", root):
                self.assertEqual(check_docs.check_local_links(), (1, 1))

    def test_missing_link_in_checkout_is_reported(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "README.md").write_text("[broken](missing.txt)", encoding="utf-8")
            with patch.object(check_docs, "ROOT", root):
                with self.assertRaisesRegex(check_docs.CheckError, "missing local target"):
                    check_docs.check_local_links()


if __name__ == "__main__":
    unittest.main()
