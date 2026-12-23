# Instructions for Claude

## Git commits and pull requests

- Do not add Claude as a co-author. Never add a `Co-Authored-By: Claude ...` trailer to commit messages.
- Do not add the `🤖 Generated with Claude Code` line, or any other Claude/AI attribution, to commit messages,
  pull request titles or pull request descriptions.

## Todos and task tracking

Todos are tracked in the `agents` folder, in two files. Keep both up to date as work is found, started and finished.

- `agents/high-level-todos.md` tracks only the high level todos, one or two lines each. No details here.
- `agents/tasks.md` is the complete task list: every task with its details, findings and status, including
  finished ones. It needs to be garbage collected from time to time: remove finished tasks that are no longer
  useful as a reference and notes that have gone stale.
