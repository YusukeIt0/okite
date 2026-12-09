# Lessons from real use

okite comes from instructions that were used every day by two agents (Claude Code and Codex) on real projects. These are the problems that shaped it.

## Rules that only grow

Before okite, every correction became a new line at the end of the instructions. The same rule ended up in up to six places, corrections sat next to the rules they corrected, and one agent started skipping parts of a long file. The fix was to list every existing instruction as it was, merge the duplicates, move the corrected text to a changelog, and rebuild the result into four layers. From then on, rules change only in place, with approval.

## An approval reviewer that guessed wrong

The first version protected the rule files in Codex with a written policy for its automatic approval reviewer: "changes to these files need the person's approval". The reviewer is a model, and it judged that writing the daily work log also needed approval. Over five days it blocked the work log five times, and the person had to repeat the same instruction each time.

The fix was to stop relying on judgement. Codex's permission profile now marks the memo and work log folders as writable and the rule files as read-only. Writing the log never reaches the reviewer, so it cannot be misjudged, and the rule files are still protected by the sandbox. Tests confirmed that a protected file stays read-only even inside a writable folder.

**Lesson:** decide protection with permissions, not with a model's judgement.

## "Propose on the second time" was skipped

The rule said to propose a promotion when a correction comes up a second time. A correction reached three times without a proposal, and the person had to say it again. Counting was done right; noticing was not.

The fix was a hook that reads the memo at session start and right after the memo is edited, and tells the agent which candidates are due.

**Lesson:** if a rule depends on an agent noticing something, give it a hook.

## A scheduled job that could not read the files

The monthly check was first scheduled with the operating system's job scheduler. On macOS, a background job cannot read files in protected folders such as Desktop without extra permissions, and it failed without any notification.

The fix was to run the check from the agents' session-start hook. It runs with the same access the agent already has, it runs on days the machine is actually used, and a month without use is checked at the next start. Failures send a notification, at most once a day.

**Lesson:** a check that can fail silently is worse than no check.

## Waiting a month to know whether a monthly check works

The check's date, result folder and notifications can be overridden, so the tests run a year of monthly and half-yearly checks in seconds: the first month, a second start in the same month, a month without use, the half-yearly review, and failures.
