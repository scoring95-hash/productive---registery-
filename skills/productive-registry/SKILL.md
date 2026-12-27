---
name: productive-registry
description: Read, summarize, and extend Productive Registry StudyOSState JSON backups for daily briefings, MVD streak protection, session-cap checks, error log review, and Grill Me flashcard creation.
---

# Productive Registry Skill for OpenJarvis

Use this skill when the user exports a backup from **Productive Registry** (`productive-registry-backup-*.json`) and asks OpenJarvis to summarize today's routine, run a morning briefing, review open `Revisit` errors, or create custom `Grill Me` active-recall flashcards ready to import back into the app.

## Helper Script

```bash
# Full daily briefing snapshot (streak, blocks, 24h budget, cap gate, upcoming tests, open errors)
python3 scripts/registry_helper.py summary ~/Downloads/productive-registry-backup.json

# List open "Revisit" error log entries
python3 scripts/registry_helper.py errors ~/Downloads/productive-registry-backup.json

# Append a custom Grill Me card into a clean importable JSON copy
python3 scripts/registry_helper.py add-card ~/Downloads/productive-registry-backup.json \
  --subject "Physics" --chapter "Electrostatics" --level "Core" \
  --question "State Gauss's Law in integral form." \
  --answer "Closed surface integral of E·dA equals Q_enclosed / epsilon_0." \
  --out /tmp/registry-updated.json
```

## Coaching Rules

1. Match the workspace vocabulary in `settings.workspace` (`appName`, `profileTag`, `primaryTrackLabel`, `sessionSingular`, `errorLogTitle`, `grillTitle`). Never leak school or JEE jargon into personal/work blueprints.
2. When `mvdActive` is true on a day, focus strictly on `settings.mvdTasks` to protect the user's streak.
3. Always write edits to a separate `--out` JSON file so the user can review and load it via **Customize → Data & Backup → Import JSON**.
