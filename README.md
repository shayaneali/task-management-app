# Task Management App — TASKR

An interactive task management web app for creating, filtering and organizing tasks in real time, with task counts and a clean, responsive interface.

## Live Demo
https://taskkerproj.netlify.app/

## Screenshot
![task-management-app screenshot](https://image.thum.io/get/width/1200/https://taskkerproj.netlify.app/)

## Tech Stack
- HTML5
- CSS3
- JavaScript (ES6+)
- Bootstrap 5
- Google Fonts

## Features
- Add, edit (inline), complete and delete tasks, each with a Low / Medium / High priority label shown as a badge
- Duplicate task: a small copy button on each task duplicates it (same text, due date and priority, not completed), saved and rendered like a normal task
- Filter and organize tasks in real time
- Filter by priority: All / Low / Medium / High buttons that work together with the status filters, search and sort
- Live task counter
- Completion progress bar above the stats: shows the percentage of tasks completed, updating on every render
- Responsive design
- Optional due date per task, shown on the task item and saved with it
- Overdue tasks: a task whose due date has passed (and is not completed) is highlighted in red with an "Overdue" tag
- Due-today highlight: a task due today (and not completed) is highlighted in amber with a "Due today" tag, so today's work stands out before it turns overdue
- Sort tasks by newest, oldest, due date (earliest first; tasks without a due date go last), or priority (High, then Medium, then Low), working with the existing filters and search
- Undo after delete: a small toast with an Undo button restores the deleted task for a few seconds
- Dark mode toggle (dark by default; switch to a light theme, choice saved in localStorage)
- Search tasks: a live text search that works together with the All/Pending/Completed filters
- Export tasks: an Export Tasks button downloads the current task list as a plain-text file
- Import tasks: an Import Tasks button reads a plain-text task file (one task per line, the same format Export produces) and adds the lines as new tasks — numbered lines, [x]/[ ] status, priority and due date are parsed back, with a short "Imported N tasks" confirmation
- Mark All Complete button in the bottom bar: marks every pending task complete (Clear Completed still works as before)
- Bulk select: tick the checkbox on any tasks to reveal a bulk bar with the selected count, then Bulk complete or Bulk delete (with a confirm prompt) acts on all of them at once; Clear selection unticks everything, and the selection only ever holds currently visible tasks
- Drag to reorder: drag a task by its ⠿ handle to a new position (an accent line shows where it will land); the new order is saved in localStorage and shown under the "Custom order (drag to reorder)" sort option, which is selected automatically after a drop — pinned tasks still float to the top

## Run Locally
Open `index.html` in a browser, or serve with any static server (e.g. VS Code Live Server).
