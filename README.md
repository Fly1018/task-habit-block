# Task & Habit Block

A task and habit manager for SiYuan Note: put interactive task cards and habit check-in cards right inside your documents, then manage everything from one dashboard.

> In short: **tasks can live in documents or only inside the plugin; habits take one click a day; everything rolls up into one dashboard.**

## What You Can Do

- **Task cards**: due dates, priorities, tags, estimates, subtasks, repeat rules, postpone / skip — all editable on the card.
- **Habit cards**: every workday (following Chinese statutory holidays and make-up workdays) / daily / weekly / monthly (including last day of month) / yearly on a chosen month and day / N-times-per-week / N-times-per-month schedules, streaks, heatmaps, pause, skip, backfill, and quantity habits (e.g. drink 2000 ml).
- **Dashboard**: four main tabs — Today / Tasks / Habits / Review — with Inbox, eight task views, projects, reports and AI review.
- **Focus timer**: Pomodoro with task binding or free focus; closing the dialog keeps the timer running and shows a mini capsule.
- **Reminders & backup**: Feishu task / calendar reminders with two-way task sync for titles, due times and completion (habit events stay one-way; habit events support multi-stage offsets such as 1 day, 1 hour and 15 minutes before), plus daily automatic local backups with export / import / restore.

## Quick Start

1. Enable **Task & Habit Block** in SiYuan `Settings → Marketplace`.
2. Click the **Task & Habit** icon in the top bar to open the dashboard.
3. In a document, type `/task` or `/habit` to insert a card. You can also use **+ Quick Add** in the dashboard, or capture a sentence in `Tasks → Inbox`.
4. Open **Today** every day to see key tasks and habits; click **🍅 Focus** when you are ready to concentrate.

## Navigation

| Main tab | What it is for |
| --- | --- |
| **Today** | Today's progress, focus summary, today's focus (manually pick and move up / down), tasks due today, overdue tasks, and today's habits. |
| **Tasks** | Inbox / All Tasks / Projects. All Tasks offers eight views: List, Board, Matrix, Calendar, Timeline, Gantt, Table and Week, with filters, search, grouping and multi-sort. |
| **Habits** | Streaks, best streak, monthly completion, this week's check-in dots and a 12-week heatmap. |
| **Review** | Reports / AI Review: completion rates, workload, trends, project and habit stats, plus generated review summaries. |

Top-right shortcuts:

- **+ Quick Add**: quickly create a task or habit, either in a document or only in plugin data.
- **🍅 Focus**: open the focus dialog.
- **Refresh**: reload task and habit data.
- **⚙ Settings**: manage reminders, Feishu reminders (including multi-stage reminders), Pomodoro, misc options and data backup in one place.

## Core Features

### Task Cards

- **Edit directly on the card**: click the title, due date, priority, tags, estimate or repeat badge to edit — no separate form needed.
- **Status**: one-off tasks support To Do / In Progress / Done / Cancelled; tick the circle to complete.
- **Subtasks**: add and tick them inline. Each subtask can have its own due date, priority, estimate, tags, notes and Pomodoro settings. Completing all subtasks completes the parent.
- **Repeat**: every workday, daily, every N days, weekly, every N weeks, monthly, every N months, or yearly on a chosen month/day; fixed schedules can enable **Skip holidays** (built-in Chinese statutory holidays and make-up workdays for 2024–2027; years outside that range fall back to Mon–Fri); monthly supports last day of month. Completing an occurrence advances to the next and records history.
- **Postpone & skip**: postpone by 1 day / 1 week / 1 month or a custom date; repeating tasks can skip one occurrence without counting as done or overdue.
- **Estimate**: enter estimated minutes and see workload totals in Today, Week view and reports.
- **Source-aware**: document tasks can jump back to their source block; local tasks stay only in plugin data.

### Habit Cards

- **Schedules**: every workday (following Chinese statutory holidays and make-up workdays) / daily / every N days, selected weekdays / every N weeks, N times per week, selected day of month / last day of month / every N months, N times per month, yearly on a selected month and day / every N years; fixed schedules can enable **Skip holidays**. Quick add and edit habit dialogs expose these check-in schedule settings directly.
- **One-click check-in**: tap the circle to check in or undo. A missed day does not break the streak by itself.
- **Skip & pause**: skip today or pause for a while; skipped and paused days do not count as missed.
- **Backfill**: click **🩹 Backfill** on a habit row or habit card to check in a past scheduled, unchecked day. The modal and card show recent backfillable dates as one-click chips. Quantity habits fill to the daily target, and the action is recorded in history. Paused days, already checked days, and unscheduled days are rejected. Habit rows show a “N missed this week” badge, and weekly dots distinguish done, missed, scheduled, skipped and paused days.
- **Quantity habits**: set a target and unit (e.g. `2000 ml`, `30 pages`), then use − / + to record progress. Reaching the target checks in automatically. In **Quick Add → Habit**, enter a title such as `drink water 2000ml` or `read 30 pages` and click **✨ Smart unit detection** to fill the target and unit and tidy the title; names like `reading` or `drink water` offer multiple unit options (e.g. reading: pages / minutes / books) as one-click chips, and `阅读30` also extracts the target 30 before you pick the unit.
- **Stats & history**: streak, best streak, monthly completion, weekly dots, 12-week heatmap and recent activity history.

### Views, Filters & Projects

- **Eight task views**: List / Board / Matrix / Calendar / Timeline / Gantt / Table / Week. All views share the same data and update in real time.
- **Task dependencies & Gantt**: Gantt bars and dependency arrows from start / due dates; pick predecessor tasks (cycles are blocked), see pending-predecessor badges and red schedule-conflict links when a successor starts before a predecessor ends. Drag a bar to reschedule or its edges to change duration, and use “Shift conflicting tasks” to cascade-shift conflicting successors; includes today jump, month bands and an unscheduled list. Task lists, tables and card views also show predecessor / waiting badges that open dependency editing, and deleting a task cleans up stale references in other tasks.
- **Grouping & sorting**: group by project; sort by smart order, due date, priority, status, project, estimate, created date or title, and chain multiple sort conditions.
- **This Week**: jump into Week view from All Tasks, drag cards across days to reschedule, and add tasks per day.
- **In-document task view block**: type `/task view` in a document to embed the same task set; switching views does not duplicate data.
- **Projects**: link tasks to projects and manage color, status, deadline, description and milestones. View progress, overdue tasks, estimates and focus stats.
- **Manage views**: hide or re-enable views you do not use in both the dashboard and embedded blocks.

### Focus Timer

- Click **🍅 Focus** in the top bar or the Focus button on a task card / row.
- Bind a task (pre-filled from the current task) or choose free focus.
- The dialog shows a ring countdown, cycle progress, Start / Pause / Skip / Stop, today's goal, focus minutes and Pomodoro count.
- Closing the dialog keeps the timer running. A mini capsule at bottom-right shows remaining time with Pause / Stop; click it to reopen.
- Switching main tabs does not interrupt the timer. Pomodoro settings live in **⚙ Settings → Pomodoro**.

## Settings & Reminders

Click **⚙ Settings** in the top-right. All sections are in one scrollable window:

| Section | Contents |
| --- | --- |
| **Reminders** | Desktop reminder switch, daily summary time, lead days, per-task reminder time, quiet hours, notification permission check, send test notification. |
| **Feishu Reminders** | Feishu app ID / App Secret, daily time, primary lead minutes, multi-stage reminder chips, sync scope, two-way task sync switch, sync now and clear. |
| **Pomodoro** | Focus length, short break, long break, long-break interval, daily goal, auto-start next phase, sound and phase notifications. |
| **Misc** | Default Quick Add location, document search, data backup (daily auto backup, backup now, export / import and restore latest) and reset data. |

The **Save Settings** button stays pinned at the bottom for Feishu reminder settings; desktop reminders, misc options, Pomodoro and the backup switch save automatically.

### Desktop Notifications

At the scheduled time, system notifications remind you about:

- Tasks due today
- Overdue tasks
- Tasks due in the next N days
- Active habits not yet checked in today

Tasks with their own reminder time also get a dedicated reminder at that time on their due date. Clicking a system notification opens the dashboard; a reminder card also appears at the bottom-right with **Snooze 10 min**, **Snooze 1 hour** and **Got it** actions, and snooze timing survives a SiYuan restart. If system notifications are unavailable or denied, the in-app reminder card is still shown.

**Quiet hours** in Settings support overnight ranges (e.g. 22:00–08:00). Notifications and reminder cards are suppressed during the period and resume afterwards; identical start and end times disable quiet hours.

### Feishu Reminders

The plugin syncs through a Feishu custom app's identity:

- Open tasks become Feishu Tasks and are reminded before their due time (Feishu Tasks supports only one reminder per task).
- Tasks sync both ways: completing a task or changing its title / due time in Feishu pulls the change back locally; local edits update the same Feishu task in place (keeping its link and reminder). Feishu completion wins; other conflicts keep local edits. Only tasks created by this plugin are synced; tasks you create in Feishu are not imported.
- Active habits become daily recurring Feishu Calendar events; besides the primary lead time, you can stack extra offsets such as 1 day, 2 hours, 1 hour, 30 minutes, 15 minutes or 5 minutes before. Duplicate offsets are merged. Habit events remain one-way reminders and Feishu event edits are not synced back.
- See the project's Feishu setup guide for creating the app, permissions and contact data scope.

### Data Backup

- **Auto backup**: when enabled, saves one local snapshot on the first launch each day and keeps the latest 7 snapshots.
- **Backup now**: saves a snapshot of current plugin settings and local tasks / habits immediately.
- **Export / import**: downloads a JSON backup file that can be imported later or on another device.
- **Restore latest**: restores the most recent auto / manual backup; a safety snapshot is saved before any import or restore.
- Importing or restoring resets Feishu sync records and re-syncs with the imported settings. Task cards inside documents are covered by normal SiYuan document backups.
- Backup files contain local settings such as the Feishu App Secret; keep them safe and do not share them with untrusted people.

### Reset Data

Use **Settings → Misc → Reset Data** to clear all projects, tasks and habits managed by the plugin:

- Deletes all projects, tasks and habits (including task / habit blocks inside documents and local tasks), and clears Today's focus, reminder state and local Feishu sync records.
- Keeps settings, view preferences and local backups, and does not delete tasks / events already created in Feishu.
- A local safety backup (settings and local tasks only, without in-document blocks) is saved before resetting. Once confirmed, this action cannot be undone.

## Data & Privacy

- **Document tasks / habits**: stored in the custom block's `content`, so they sync, back up and export with your SiYuan documents.
- **Local tasks**: when "do not write to document" is checked, tasks are stored only in the current workspace's plugin data, never inserted into documents.
- **Settings & secrets**: Feishu App ID / App Secret, saved filters and view preferences stay in the current workspace's plugin settings and are not synced with documents. Exported backups include these settings; keep them safe.
- **Local backup snapshots**: stored in the current workspace's plugin data, keeping at most the latest 7 snapshots.
- **History**: each card keeps the latest 500 activity records.

## FAQ

**Why isn't a task showing in Inbox?**

Inbox only holds lightweight items that are open, have no due date, no tags and no repeat rule. Adding a date, project or tag moves the item out of Inbox automatically.

**What is the difference between local tasks and document tasks?**

Document tasks are written into SiYuan documents and sync with them. Local tasks live only in plugin data, keeping documents clean, but they do not travel automatically to another workspace.

**I did not receive a Feishu reminder. What should I check?**

Check that Feishu reminders are enabled, the App ID / App Secret are correct, the app is published with the required permissions, the contact data scope covers all members, reminder offsets have not already passed, and there are due tasks or active habits. Open **Settings → Feishu Reminders** and click **Sync Now** to inspect the latest status.

**It says kernel proxy sending failed. What is that?**

Usually a stale proxy environment variable (for example `HTTP_PROXY=http://127.0.0.1:7897`) is left on the machine while the proxy app is not running. Remove the stale environment variable, or choose a direct connection in SiYuan's network settings and restart SiYuan. The plugin tries a direct connection to Feishu first and only falls back to the kernel proxy when needed.

**Why are desktop notifications not appearing?**

Make sure SiYuan is running, system notification permission is allowed, and desktop reminders are enabled in Settings. Browser desktop users also need to grant notification permission. When system notifications are unavailable, the plugin falls back to an in-app notice.

**How do I insert a task or habit in a document?**

Type `/task`, `/habit` or `/task view` in a document, or use the command palette to search for "Insert Task Block", "Insert Habit Block" or "Insert Task View Block".

## Installation & Updates

- **From Marketplace**: search for **Task & Habit Block** in SiYuan `Settings → Marketplace`.
- **Manual install**: unzip `package.zip` into `<workspace>/data/plugins/task-habit-block/`, restart SiYuan, then enable it in `Settings → Marketplace → Downloaded`.
- **Updates**: overwrite-install and restart SiYuan, or toggle the plugin off and on once. Task and habit data stay in documents or workspace data, so updates do not erase them.

## License

MIT License