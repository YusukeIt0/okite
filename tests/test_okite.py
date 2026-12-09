"""End-to-end tests: install into a throwaway home and workspace, then run every script.

Time is simulated with OKITE_TODAY, so a year of monthly and half-yearly checks runs in seconds.
Nothing outside the temporary folder is touched, and notifications are printed instead of sent.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable


class Env:
    def __init__(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="okite-test-")).resolve()
        self.home = self.tmp / "home"
        self.ws = self.tmp / "work"
        self.home.mkdir()
        self.ws.mkdir()
        self.ins = self.ws / ".agent-instructions"
        self.results = self.tmp / "results"
        self.log = self.tmp / "check.log"

    def env(self, **extra):
        e = dict(os.environ, HOME=str(self.home), OKITE_QUIET="1", OKITE_LOG=str(self.log),
                 OKITE_CONFIG=str(self.ins / "okite.json"))
        e.update({k: str(v) for k, v in extra.items()})
        return e

    def run(self, args, stdin=None, **extra):
        return subprocess.run([PY] + [str(a) for a in args], input=stdin, capture_output=True, text=True,
                              env=self.env(**extra), timeout=120)

    def install(self, *flags):
        r = self.run([ROOT / "install.py", "--workspace", self.ws, *flags, "--apply"])
        assert r.returncode == 0, r.stderr
        cfg = json.loads((self.ins / "okite.json").read_text())
        cfg["check_public_repos"] = False  # no network in tests
        (self.ins / "okite.json").write_text(json.dumps(cfg))
        return r

    def check(self, day, results=None):
        return self.run([self.ins / "bin" / "check.py"], OKITE_TODAY=day, OKITE_RESULTS=results or self.results)

    def close(self):
        shutil.rmtree(self.tmp, ignore_errors=True)


class InstallTest(unittest.TestCase):
    def setUp(self):
        self.e = Env()
        self.addCleanup(self.e.close)

    def test_preview_changes_nothing(self):
        r = self.e.run([ROOT / "install.py", "--workspace", self.e.ws, "--claude", "--codex"])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("Nothing changed", r.stdout)
        self.assertEqual(list(self.e.ws.iterdir()), [])
        self.assertFalse((self.e.home / ".claude").exists())
        self.assertFalse((self.e.home / ".codex").exists())

    def test_install_creates_the_layers_without_placeholders(self):
        self.e.install("--claude", "--codex")
        for p in [self.e.ws / "AGENTS.md", self.e.ins / "common-work.md", self.e.ins / "candidates.md",
                  self.e.ins / "CHANGELOG.md", self.e.ins / "checks" / "README.md",
                  self.e.home / ".claude" / "CLAUDE.md", self.e.home / ".codex" / "AGENTS.md"]:
            self.assertTrue(p.exists(), p)
            self.assertNotIn("{{", p.read_text(), p)
        self.assertIn(str(self.e.ws), (self.e.ws / "AGENTS.md").read_text())

    def test_entry_fits_the_length_limits(self):
        self.e.install()
        text = (self.e.ws / "AGENTS.md").read_text()
        self.assertLessEqual(text.count("\n"), 200)
        self.assertLess(len(text.encode()), 32 * 1024)

    def test_rerun_keeps_existing_files_and_does_not_duplicate_hooks(self):
        self.e.install("--claude", "--codex")
        (self.e.ws / "AGENTS.md").write_text("mine\n")
        self.e.install("--claude", "--codex")
        self.assertEqual((self.e.ws / "AGENTS.md").read_text(), "mine\n")
        settings = json.loads((self.e.home / ".claude" / "settings.json").read_text())
        commands = [h["command"] for g in settings["hooks"]["SessionStart"] for h in g["hooks"]]
        self.assertEqual(len(commands), len(set(commands)))
        self.assertTrue(any("check.py" in c for c in commands))
        self.assertTrue(list((self.e.home / ".claude").glob("settings.json.okite-backup-*")))

    def test_existing_claude_settings_are_kept(self):
        (self.e.home / ".claude").mkdir()
        (self.e.home / ".claude" / "settings.json").write_text(json.dumps({"model": "x", "hooks": {"Stop": [{"hooks": []}]}}))
        self.e.install("--claude")
        settings = json.loads((self.e.home / ".claude" / "settings.json").read_text())
        self.assertEqual(settings["model"], "x")
        self.assertIn("Stop", settings["hooks"])
        self.assertIn(f"Edit(/{self.e.ws / 'AGENTS.md'})", settings["permissions"]["ask"])


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.e = Env()
        self.addCleanup(self.e.close)
        self.e.install("--claude")

    def result(self, month):
        return (self.e.results / f"{month}.md").read_text()

    def test_first_run_writes_the_month_and_notifies(self):
        r = self.e.check("2027-01-04")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("[notification]", r.stdout)
        self.assertIn("## Monthly check", self.result("2027-01"))

    def test_second_start_in_the_same_month_does_nothing(self):
        self.e.check("2027-01-04")
        before = self.result("2027-01")
        r = self.e.check("2027-01-20")
        self.assertEqual(r.stdout, "")
        self.assertEqual(self.result("2027-01"), before)

    def test_a_month_without_use_is_checked_at_the_next_start(self):
        self.e.check("2027-01-04")
        self.e.check("2027-03-02")  # February: the machine was not used
        self.assertEqual(sorted(p.name for p in self.e.results.iterdir()), ["2027-01.md", "2027-03.md"])

    def test_half_yearly_review_comes_every_six_months(self):
        for month in range(1, 9):
            self.e.check(f"2027-{month:02d}-01")
        due = [m for m in range(1, 9) if "## Half-yearly review" in self.result(f"2027-{m:02d}")]
        self.assertEqual(due, [1, 7])

    def test_stale_and_repeated_candidates_are_listed(self):
        (self.e.ins / "candidates.md").write_text(
            "## Candidates\n\n### Old one\n- Status: candidate\n- Count: 1\n- Last: 2026-10-01\n\n"
            "### Twice\n- Status: candidate\n- Count: 2\n- Last: 2027-01-02\n\n## Conflicts\n")
        self.e.check("2027-01-04")
        text = self.result("2027-01")
        self.assertIn("Old one (last seen 95 days ago)", text)
        self.assertIn("- Twice", text)

    def test_dates_in_rules_and_missing_cards_are_reported(self):
        (self.e.ins / "common-work.md").write_text("- Do this (2026-11-05 per the owner).\n")
        subprocess.run(["git", "init", "-q", str(self.e.ws / "app")], check=True)
        self.e.check("2027-01-04")
        text = self.result("2027-01")
        self.assertIn("date 2026-11-05", text)
        self.assertIn("app (no card", text)

    def test_failure_is_notified_once_a_day(self):
        blocked = self.e.tmp / "not-a-folder"
        blocked.write_text("")
        first = self.e.check("2027-01-04", results=blocked / "sub")
        second = self.e.check("2027-01-04", results=blocked / "sub")
        self.assertEqual(first.returncode, 1)
        self.assertIn("failed", first.stdout)
        self.assertEqual(second.returncode, 1)
        self.assertEqual(second.stdout, "")


class PromotionReminderTest(unittest.TestCase):
    def setUp(self):
        self.e = Env()
        self.addCleanup(self.e.close)
        self.e.install()
        (self.e.ins / "candidates.md").write_text(
            "## Candidates\n\n"
            "### Second time\n- Status: candidate\n- Count: 2\n\n"
            "### Already proposed\n- Status: proposed (2027-01-10)\n- Count: 3\n\n"
            "### Only once\n- Status: candidate\n- Count: 1\n\n"
            "### Declined for now\n- Status: candidate (proposed, the person said later)\n- Count: 2\n\n"
            "## Conflicts\n")

    def remind(self, event):
        r = self.e.run([self.e.ins / "bin" / "pending_promotions.py"], stdin=json.dumps(event))
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_session_start_lists_only_unproposed_repeats(self):
        out = json.loads(self.remind({"hook_event_name": "SessionStart"}))["hookSpecificOutput"]
        self.assertEqual(out["hookEventName"], "SessionStart")
        self.assertIn("Second time", out["additionalContext"])
        for other in ("Already proposed", "Only once", "Declined for now"):
            self.assertNotIn(other, out["additionalContext"])

    def test_after_editing_the_memo_but_not_other_files(self):
        memo = str(self.e.ins / "candidates.md")
        self.assertIn("Second time", self.remind({"hook_event_name": "PostToolUse", "tool_input": {"file_path": memo}}))
        self.assertEqual(self.remind({"hook_event_name": "PostToolUse", "tool_input": {"file_path": "/x/notes.md"}}), "")

    def test_bad_input_never_blocks(self):
        r = self.e.run([self.e.ins / "bin" / "pending_promotions.py"], stdin="not json", OKITE_CONFIG="/nonexistent")
        self.assertEqual((r.returncode, r.stdout), (0, ""))


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.e = Env()
        self.addCleanup(self.e.close)
        self.e.install()

    def guard(self, command):
        return self.e.run([self.e.ins / "bin" / "guard_instruction_files.py"],
                          stdin=json.dumps({"tool_input": {"command": command}})).returncode

    def test_writes_to_rule_files_are_blocked(self):
        rules = self.e.ins / "common-work.md"
        self.assertEqual(self.guard(f"echo x >> '{rules}'"), 2)
        self.assertEqual(self.guard(f"sed -i '' s/a/b/ {self.e.ins}/projects/app.md"), 2)
        self.assertEqual(self.guard(f"cp /tmp/x {self.e.ws}/AGENTS.md"), 2)

    def test_reads_and_unprotected_files_are_allowed(self):
        self.assertEqual(self.guard(f"cat {self.e.ins}/common-work.md | grep rule"), 0)
        self.assertEqual(self.guard(f"echo x >> {self.e.ins}/candidates.md"), 0)
        self.assertEqual(self.guard("npm test"), 0)


class PushGuardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="okite-push-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.git = lambda *a: subprocess.run(["git", "-C", str(self.repo), *a], capture_output=True, text=True)
        subprocess.run(["git", "init", "-q", "--bare", str(self.tmp / "remote.git")], check=True)
        self.repo = self.tmp / "repo"
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        self.git("remote", "add", "origin", str(self.tmp / "remote.git"))
        r = subprocess.run([PY, ROOT / "install.py", "--guard", self.repo, "--apply"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def commit_and_push(self, name):
        (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / name).write_text("x\n")
        self.git("add", "-A")
        self.git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", name)
        return self.git("push", "-q", "origin", "HEAD:main").returncode

    def test_clean_push_passes_and_agent_files_are_blocked(self):
        self.assertEqual(self.commit_and_push("README.md"), 0)
        self.assertNotEqual(self.commit_and_push("AGENTS.md"), 0)

    def test_published_files_can_be_allowed(self):
        (self.repo / ".git" / "okite-allowed-ai-files").write_text("templates/AGENTS.md\n")
        self.assertEqual(self.commit_and_push("templates/AGENTS.md"), 0)
        self.assertNotEqual(self.commit_and_push(".claude/settings.json"), 0)


if __name__ == "__main__":
    unittest.main()
