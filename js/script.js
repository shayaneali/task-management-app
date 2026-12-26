const STORAGE_KEY = 'taskr_tasks';
    let tasks = [];
    let activeFilter = 'all';
    let hideCompleted = false;
    let activePriority = 'all'; // 'all' | 'Low' | 'Medium' | 'High'
    let sortOrder = 'newest'; // 'newest' | 'custom' | 'oldest' | 'az' | 'due' | 'priority' — tasks are stored in display order (newest first until dragged into a custom order)
    let selectedIds = new Set(); // bulk-select checkboxes (visible tasks only, not saved)

    // --- Dark mode toggle (dark is the default theme, choice persists) ---
    const THEME_KEY = 'taskr_theme';
    function applyTheme(theme) {
      const light = theme === 'light';
      document.body.classList.toggle('light', light);
      const btn = document.getElementById('theme-toggle');
      if (btn) btn.textContent = light ? '🌙 Dark mode' : '☀️ Light mode';
    }
    function loadTheme() {
      try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; }
      catch { return 'dark'; }
    }
    document.getElementById('theme-toggle').addEventListener('click', () => {
      const next = document.body.classList.contains('light') ? 'dark' : 'light';
      try { localStorage.setItem(THEME_KEY, next); } catch {}
      applyTheme(next);
    });
    let searchQuery = '';

    // --- Load from localStorage ---
    function load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        tasks = raw ? JSON.parse(raw) : [];
      } catch { tasks = []; }
      // Tasks saved before subtasks existed have no `subtasks` field,
      // which reads as an empty checklist — they stay usable as-is.
      tasks.forEach(t => { if (!Array.isArray(t.subtasks)) t.subtasks = []; t.pinned=!!t.pinned; t.notes=t.notes||''; if(!Array.isArray(t.tags))t.tags=[]; if(t.repeat!=='daily'&&t.repeat!=='weekly')t.repeat=''; });
    }

    // --- Save to localStorage ---
    function save() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    }

    // --- Add task (dueDate is an optional 'YYYY-MM-DD' string; priority defaults to Medium) ---
    function addTask(text, dueDate, priority, repeat) {
      const trimmed = text.trim();
      if (!trimmed) return;
      tasks.unshift({
        id: Date.now(),
        text: trimmed,
        priority: priority || 'Medium',
        completed: false,
        archived: false,
        createdAt: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        dueDate: dueDate || null,
        subtasks: [], pinned:false, notes:'', tags:[], repeat: (repeat==='daily'||repeat==='weekly') ? repeat : ''
      });
      save();
      render();
    }

    // --- Format a stored due date for display, e.g. 'Due 28 Oct' ---
    function formatDueDate(dueDate) {
      if (!dueDate) return '';
      const d = new Date(dueDate + 'T00:00:00');
      if (isNaN(d)) return '';
      return 'Due ' + d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    }

    // --- Overdue: a due date before today on a task that is not completed ---
    function isOverdue(task) {
      if (!task || task.completed || !task.dueDate) return false;
      const due = new Date(task.dueDate + 'T00:00:00');
      if (isNaN(due)) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return due < today;
    }

    // --- Due today: a due date of today on a task that is not completed ---
    function isDueToday(task) {
      if (!task || task.completed || !task.dueDate) return false;
      const due = new Date(task.dueDate + 'T00:00:00');
      if (isNaN(due)) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return due.getTime() === today.getTime();
    }

    // --- Toggle complete ---
    function toggleTask(id) {
      const t = tasks.find(t => t.id === id);
      if (t) { t.completed = !t.completed; save(); render(); }
    }

    // --- Subtasks: each task holds a small checklist of sub-items that
    // can be added and ticked; stored on the task and saved with it. ---
    function nextSubtaskId(task) {
      let id = Date.now();
      const subs = task.subtasks || [];
      while (subs.some(s => s.id === id)) id++;
      return id;
    }
    function addSubtask(taskId, text) {
      const t = tasks.find(t => t.id === taskId);
      const trimmed = (text || '').trim();
      if (!t || !trimmed) return;
      if (!Array.isArray(t.subtasks)) t.subtasks = [];
      t.subtasks.push({ id: nextSubtaskId(t), text: trimmed, done: false });
      save();
      render();
      // Keep the add box focused so several sub-tasks can be typed in a row.
      const input = document.querySelector('.sub-input[data-task="' + taskId + '"]');
      if (input) input.focus();
    }
    function toggleSubtask(taskId, subId) {
      const t = tasks.find(t => t.id === taskId);
      const s = t && (t.subtasks || []).find(s => s.id === subId);
      if (s) { s.done = !s.done; save(); render(); }
    }
    function deleteSubtask(taskId, subId) {
      const t = tasks.find(t => t.id === taskId);
      if (!t || !Array.isArray(t.subtasks)) return;
      t.subtasks = t.subtasks.filter(s => s.id !== subId);
      save();
      render();
    }

    // --- Edit task (inline) ---
    function editTask(id, itemEl) {
      const t = tasks.find(t => t.id === id);
      if (!t || !itemEl) return;
      const span = itemEl.querySelector('.task-text');
      if (!span || itemEl.querySelector('.edit-input')) return;

      const input = document.createElement('input');
      input.className = 'edit-input';
      input.type = 'text';
      input.maxLength = 200;
      input.value = t.text;
      span.replaceWith(input);
      input.focus();
      input.select();

      let done = false;
      const commit = saveIt => {
        if (done) return;
        done = true;
        const text = input.value.trim();
        if (saveIt && text) { t.text = text; save(); }
        render();
      };
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') commit(true);
        if (e.key === 'Escape') commit(false);
      });
      input.addEventListener('blur', () => commit(true));
    }

    // --- Delete task: asks first, then offers a short undo window ---
    let lastDeleted = null; // { task, index } of the most recently deleted task
    let undoTimer = null;

    function hideUndoToast() {
      const toast = document.getElementById('undo-toast');
      if (toast) toast.style.display = 'none';
      if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
      lastDeleted = null;
    }

    function showUndoToast() {
      const toast = document.getElementById('undo-toast');
      if (!toast) return;
      if (undoTimer) clearTimeout(undoTimer);
      toast.style.display = 'flex';
      // Undo stays available for 5 seconds, then the deletion is final.
      undoTimer = setTimeout(hideUndoToast, 5000);
    }

    function undoDelete() {
      if (!lastDeleted) return;
      const { task, index } = lastDeleted;
      if (index >= 0 && index <= tasks.length) tasks.splice(index, 0, task);
      else tasks.unshift(task);
      hideUndoToast();
      save();
      render();
    }

    function deleteTask(id) {
      const index = tasks.findIndex(t => t.id === id);
      if (index === -1) return;
      if (!confirm('Delete "' + tasks[index].text + '"?')) return;
      lastDeleted = { task: tasks[index], index };
      tasks = tasks.filter(t => t.id !== id);
      save();
      render();
      showUndoToast();
    }

    // --- Duplicate task: copies text, due date and priority (not completed),
    // inserted right after the original and saved like a normal task.
    // Subtasks are copied too, reset to unticked on the copy. ---
    function duplicateTask(id) {
      const index = tasks.findIndex(t => t.id === id);
      if (index === -1) return;
      const src = tasks[index];
      let newId = Date.now();
      while (tasks.some(t => t.id === newId)) newId++;
      const copy = {
        id: newId,
        text: src.text,
        priority: src.priority || 'Medium',
        completed: false,
        archived: false,
        createdAt: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        dueDate: src.dueDate || null,
        subtasks: (src.subtasks || []).map((s, i) => ({ id: newId + 1 + i, text: s.text, done: false })),
        pinned: !!src.pinned, notes: src.notes || '', tags: (src.tags || []).slice(),
        repeat: (src.repeat==='daily'||src.repeat==='weekly') ? src.repeat : ''
      };
      tasks.splice(index + 1, 0, copy);
      save();
      render();
    }

    // --- Archive: move a completed task out of the working list into
    // the Archived view. Only completed tasks can be archived; pending
    // tasks never show the Archive button. Archived tasks are hidden
    // from All / Pending / Completed and from the stats, and Clear
    // Completed never deletes them. ---
    function archiveTask(id) {
      const t = tasks.find(t => t.id === id);
      if (t && t.completed && !t.archived) { t.archived = true; save(); render(); }
    }

    // --- Restore: move an archived task back to the working list,
    // keeping whatever completed state it had. ---
    function restoreTask(id) {
      const t = tasks.find(t => t.id === id);
      if (t && t.archived) { t.archived = false; save(); render(); }
    }

    // --- Mark all complete: marks every pending task complete.
    // Clear Completed keeps working as before (it removes completed tasks).
    function markAllComplete() {
      if (!tasks.some(t => !t.completed && !t.archived)) return;
      tasks.forEach(t => { if (!t.archived) t.completed = true; });
      save();
      render();
    }

    // --- Bulk select: tick the checkbox on tasks, then complete or
    // delete them all at once from the bulk bar. Selection only ever
    // holds currently visible tasks (render prunes it), so a bulk
    // action can never touch a task hidden by a filter or search. ---
    function updateBulkBar() {
      const bar = document.getElementById('bulk-bar');
      const count = document.getElementById('bulk-count');
      if (!bar || !count) return;
      bar.hidden = selectedIds.size === 0;
      count.textContent = selectedIds.size + ' selected';
    }

    function bulkComplete() {
      if (selectedIds.size === 0) return;
      tasks.forEach(t => { if (selectedIds.has(t.id)) t.completed = true; });
      selectedIds.clear();
      save();
      render();
    }

    function bulkDelete() {
      if (selectedIds.size === 0) return;
      const label = selectedIds.size === 1 ? '1 task' : selectedIds.size + ' tasks';
      if (!confirm('Delete ' + label + '? This cannot be undone.')) return;
      tasks = tasks.filter(t => !selectedIds.has(t.id));
      selectedIds.clear();
      save();
      render();
    }

    // --- Clear completed (archived tasks are kept — the archive is
    // only emptied by deleting tasks from the Archived view) ---
    function clearCompleted() {
      tasks = tasks.filter(t => !t.completed || t.archived);
      save();
      render();
    }

    // --- Delete all tasks: removes every task after a confirm prompt,
    // so a stray click cannot wipe the list. Empty list is a no-op. ---
    function deleteAllTasks() {
      if (tasks.length === 0) return;
      const label = tasks.length === 1 ? '1 task' : tasks.length + ' tasks';
      if (!confirm('Delete all ' + label + '? This cannot be undone.')) return;
      tasks = [];
      save();
      render();
    }

    // --- Export tasks: downloads the current task list as a plain-text file ---
    function exportTasks() {
      const lines = ['TASKR — My Tasks', ''];
      if (tasks.length === 0) {
        lines.push('No tasks yet.');
      } else {
        tasks.forEach((t, i) => {
          const status = t.completed ? '[x]' : '[ ]';
          const due = t.dueDate ? ' — ' + formatDueDate(t.dueDate) : '';
          lines.push((i + 1) + '. ' + status + ' ' + t.text + ' (' + (t.priority || 'Medium') + ')' + due);
        });
      }
      const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'taskr-tasks.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    // --- Import tasks: reads a plain-text task file (one task per line,
    // the same format the Export button produces) and adds the lines as
    // new tasks. Header lines and blank lines are skipped; a leading
    // "1. " number, "[x]"/"[ ]" status, trailing " (Priority)" and
    // trailing " — Due 28 Oct" are parsed back into the task fields. ---
    const IMPORT_MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

    function parseImportedLine(line) {
      let s = line.trim();
      if (!s) return null;
      if (s === 'TASKR — My Tasks' || s === 'No tasks yet.') return null;
      s = s.replace(/^\d+\.\s*/, '');
      let completed = false;
      const status = s.match(/^\[(x| )\]\s*/i);
      if (status) { completed = status[1].toLowerCase() === 'x'; s = s.slice(status[0].length); }
      let dueDate = null;
      const due = s.match(/\s*—\s*Due\s+(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*$/i);
      if (due) {
        const monthName = due[2][0].toUpperCase() + due[2].slice(1).toLowerCase();
        const d = new Date(new Date().getFullYear(), IMPORT_MONTHS[monthName], Number(due[1]));
        if (!isNaN(d)) dueDate = d.toISOString().slice(0, 10);
        s = s.slice(0, due.index).trim();
      }
      let priority = 'Medium';
      const prio = s.match(/\s*\((Low|Medium|High)\)\s*$/i);
      if (prio) { priority = prio[1][0].toUpperCase() + prio[1].slice(1).toLowerCase(); s = s.slice(0, prio.index).trim(); }
      if (!s) return null;
      return { text: s, priority, completed, dueDate };
    }

    function importTasksFromText(text) {
      const parsed = text.split(/\r?\n/).map(parseImportedLine).filter(Boolean);
      let added = 0;
      parsed.forEach(p => {
        let newId = Date.now();
        while (tasks.some(t => t.id === newId)) newId++;
        tasks.unshift({
          id: newId,
          text: p.text,
          priority: p.priority,
          completed: p.completed,
          archived: false,
          createdAt: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          dueDate: p.dueDate,
          subtasks: []
        });
        added++;
      });
      if (added > 0) { save(); render(); }
      return added;
    }

    // --- Get filtered tasks ---
    // Archived tasks live in their own view: they are hidden from All /
    // Pending / Completed, and the Archived filter shows only them.
    // (Tasks saved before archiving existed have no `archived` field,
    // which reads as false — they stay in the working list.)
    function filteredBase() {
      let list;
      if (activeFilter === 'archived') {
        list = tasks.filter(t => t.archived);
      } else {
        const active = tasks.filter(t => !t.archived);
        if (activeFilter === 'pending')   list = active.filter(t => !t.completed);
        else if (activeFilter === 'completed') list = active.filter(t => t.completed);
        else list = active.slice();
      }
      // Priority filter works together with the status filter above.
      if (activePriority !== 'all') list = list.filter(t => (t.priority || 'Medium') === activePriority);
      // Live text search works together with the status and priority filters above.
      // It matches the task title, and also the task's priority text, so typing
      // "high", "medium" or "low" shows only tasks of that priority.
      if (searchQuery) list = list.filter(t =>
        t.text.toLowerCase().includes(searchQuery) ||
        (t.priority || 'Medium').toLowerCase().includes(searchQuery));
      // Tasks are stored newest-first, so oldest order is just the reverse;
      // filtering and searching happen first, so sorting works with both.
      // Due-date order: earliest due date first; tasks with no due date
      // (or an invalid one) go last, keeping their relative order.
      // Priority order: High first, then Medium, then Low; tasks with
      // the same priority keep their relative order (sort is stable).
      // A–Z order: alphabetical by task title, case-insensitive;
      // tasks with the same title keep their relative order (sort is stable).
      if (sortOrder === 'az') {
        return list.slice().sort((a, b) =>
          a.text.localeCompare(b.text, undefined, { sensitivity: 'base' }));
      }
      if (sortOrder === 'priority') {
        const rank = { High: 0, Medium: 1, Low: 2 };
        return list.slice().sort((a, b) =>
          (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1));
      }
      if (sortOrder === 'due') {
        return list.slice().sort((a, b) => {
          const da = a.dueDate ? new Date(a.dueDate + 'T00:00:00') : NaN;
          const db = b.dueDate ? new Date(b.dueDate + 'T00:00:00') : NaN;
          const aHas = !isNaN(da), bHas = !isNaN(db);
          if (aHas && bHas) return da - db;
          if (aHas) return -1;
          if (bHas) return 1;
          return 0;
        });
      }
      // 'newest' and 'custom' both show the stored order: new tasks are
      // added at the front, and dragging a task rewrites that order.
      return sortOrder === 'oldest' ? list.reverse() : list;
    }

    // --- Update stats ---
    // Stats cover the working list only — archived tasks are counted
    // on the Archived filter button instead.
    function updateStats() {
      const active  = tasks.filter(t => !t.archived);
      const total   = active.length;
      const done    = active.filter(t => t.completed).length;
      const pending = total - done;
      document.getElementById('stat-total').textContent   = total;
      document.getElementById('stat-pending').textContent = pending;
      document.getElementById('stat-done').textContent    = done;
      const archivedBtn = document.querySelector('.filter-btn[data-filter="archived"]');
      if (archivedBtn) {
        const n = tasks.filter(t => t.archived).length;
        archivedBtn.textContent = n > 0 ? 'Archived (' + n + ')' : 'Archived';
      }
      [['all',total],['pending',pending],['completed',done]].forEach(([f,n])=>{const b=document.querySelector('.filter-btn[data-filter="'+f+'"]');if(b)b.textContent=f[0].toUpperCase()+f.slice(1)+' ('+n+')';});
      document.getElementById('remaining-count').textContent =
        pending === 0 ? 'All caught up ✓' : `${pending} task${pending !== 1 ? 's' : ''} remaining`;
      // Completion progress bar: percentage of tasks done, updated on every render.
      const pct = total === 0 ? 0 : Math.round((done / total) * 100);
      const bar = document.getElementById('progress-bar');
      if (bar) bar.style.width = pct + '%';
      const wrap = document.getElementById('progress-wrap');
      if (wrap) wrap.setAttribute('aria-valuenow', String(pct));
      const label = document.getElementById('progress-label');
      if (label) label.textContent = pct + '% complete';
    }

    // --- Render ---
    function render() {
      const list  = document.getElementById('task-list');
      const empty = document.getElementById('empty-state');
      const emptyText = document.getElementById('empty-state-text');
      const items = filtered();
      // Bulk selection only holds visible tasks: drop any selected id
      // that the current filter/search no longer shows.
      const visibleIds = new Set(items.map(t => t.id));
      selectedIds = new Set([...selectedIds].filter(id => visibleIds.has(id)));

      list.innerHTML = '';

      if (items.length === 0) {
        empty.style.display = 'block';
        if (emptyText) emptyText.textContent =
          activeFilter === 'archived' ? 'Nothing archived yet.' : 'Nothing here yet.';
      } else {
        empty.style.display = 'none';
        items.forEach(task => {
          const el = document.createElement('div');
          el.dataset.id = task.id;
          el.className = 'task-item' + (task.completed ? ' completed' : '') + (isOverdue(task) ? ' overdue' : '') + (isDueToday(task) ? ' due-today' : '') + (selectedIds.has(task.id) ? ' selected' : '');
          // Archived view: Restore instead of Archive. Working views:
          // completed tasks get an Archive button; pending tasks do not.
          const archiveControl = activeFilter === 'archived'
            ? `<button class="restore-btn" data-id="${task.id}" title="Restore to list">Restore</button>`
            : (task.completed
              ? `<button class="archive-btn" data-id="${task.id}" title="Archive">Archive</button>`
              : '');
          // Subtask checklist: small checkable list under the task row,
          // with a done/total count and an add box. Stored on the task.
          const subs = task.subtasks || [];
          const subsDone = subs.filter(s => s.done).length;
          const subHtml = `
            <div class="subtasks">
              <div class="subtasks-head">Sub-tasks (${subsDone}/${subs.length})</div>
              ${subs.map(s => `
              <div class="sub-item${s.done ? ' done' : ''}">
                <span class="sub-check" data-task="${task.id}" data-sub="${s.id}" title="Toggle sub-task">${s.done ? '✓' : ''}</span>
                <span class="sub-text">${escHtml(s.text)}</span>
                <button class="sub-del" data-task="${task.id}" data-sub="${s.id}" title="Delete sub-task">✕</button>
              </div>`).join('')}
              <div class="sub-add-row">
                <input type="text" class="sub-input" data-task="${task.id}" placeholder="Add a sub-task…" maxlength="200" aria-label="Add a sub-task">
                <button class="sub-add-btn" data-task="${task.id}" type="button">Add</button>
              </div>
            </div>`;
          const tagHtml=(task.tags||[]).map(t=>'<span class="tag-badge">#'+escHtml(t)+'</span>').join(' ');
          const notesHtml=task.notes?'<div class="task-notes">'+escHtml(task.notes)+'</div>':'';
          el.innerHTML = `
            <span class="drag-handle" title="Drag to reorder" aria-hidden="true">⠿</span>
            <input type="checkbox" class="bulk-check" data-id="${task.id}" ${selectedIds.has(task.id) ? 'checked' : ''} aria-label="Select task for bulk actions" title="Select for bulk actions">
            <div class="check-wrap" data-id="${task.id}" title="Toggle complete">
              <span class="check-icon">✓</span>
            </div>
            <span class="task-text">${escHtml(task.text)}</span>
            ${task.dueDate ? `<span class="task-due">${escHtml(formatDueDate(task.dueDate))}</span>` : ''}
            ${isOverdue(task) ? '<span class="overdue-tag">Overdue</span>' : ''}
            ${isDueToday(task) ? '<span class="due-today-tag">Due today</span>' : ''}
            <span class="priority-badge priority-${(task.priority || 'Medium').toLowerCase()}">${escHtml(task.priority || 'Medium')}</span>
            ${task.repeat ? `<span class="repeat-badge" title="Repeats ${task.repeat}">🔁 ${task.repeat === 'daily' ? 'Daily' : 'Weekly'}</span>` : ''}
            <span class="task-date">${task.createdAt}</span> ${tagHtml}
            <button class="pin-btn" data-id="${task.id}" title="${task.pinned?'Unpin':'Pin to top'}">${task.pinned?'📌':'📍'}</button>
            <button class="notes-btn" data-id="${task.id}" title="Notes">📝</button>
            <button class="tags-btn" data-id="${task.id}" title="Tags">🏷️</button>
            <button class="repeat-btn" data-id="${task.id}" title="Repeat: ${task.repeat || 'off'} (tap to change)" aria-label="Toggle repeat for this task">🔁</button>
            <button class="edit-btn" data-id="${task.id}" title="Edit">✎</button>
            <button class="dup-btn" data-id="${task.id}" title="Duplicate">⧉</button>
            ${archiveControl}
            <button class="del-btn" data-id="${task.id}" title="Delete">✕</button>
            ${notesHtml}
            ${subHtml}
          `;
          list.appendChild(el);
        });
      }

      updateStats();
      updateBulkBar();
    }

    // --- Escape HTML ---
    function escHtml(str) {
      return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // --- Event delegation ---
    document.getElementById('task-list').addEventListener('click', e => {
      const check = e.target.closest('.check-wrap');
      const del   = e.target.closest('.del-btn');
      const edit  = e.target.closest('.edit-btn');
      const dup   = e.target.closest('.dup-btn');
      const arch  = e.target.closest('.archive-btn');
      const rest  = e.target.closest('.restore-btn');
      const subCheck = e.target.closest('.sub-check');
      const subDel   = e.target.closest('.sub-del');
      const subAdd   = e.target.closest('.sub-add-btn');
      const pin=e.target.closest('.pin-btn'), notesB=e.target.closest('.notes-btn'), tagsB=e.target.closest('.tags-btn'), repeatB=e.target.closest('.repeat-btn');
      if(pin)togglePin(Number(pin.dataset.id));
      if(notesB)editNotes(Number(notesB.dataset.id));
      if(tagsB)editTags(Number(tagsB.dataset.id));
      if(repeatB)toggleRepeat(Number(repeatB.dataset.id));
      if (check) toggleTask(Number(check.dataset.id));
      if (del)   deleteTask(Number(del.dataset.id));
      if (edit)  editTask(Number(edit.dataset.id), edit.closest('.task-item'));
      if (dup)   duplicateTask(Number(dup.dataset.id));
      if (arch)  archiveTask(Number(arch.dataset.id));
      if (rest)  restoreTask(Number(rest.dataset.id));
      if (subCheck) toggleSubtask(Number(subCheck.dataset.task), Number(subCheck.dataset.sub));
      if (subDel) deleteSubtask(Number(subDel.dataset.task), Number(subDel.dataset.sub));
      if (subAdd) {
        const row = subAdd.closest('.sub-add-row');
        const input = row && row.querySelector('.sub-input');
        if (input) addSubtask(Number(subAdd.dataset.task), input.value);
      }
    });

    // Enter in a sub-task add box adds the sub-task (same as its Add button).
    document.getElementById('task-list').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const input = e.target.closest('.sub-input');
      if (input) addSubtask(Number(input.dataset.task), input.value);
    });

    // --- Quick due-date buttons: Today / Tomorrow ---
    // Format a Date as a local 'YYYY-MM-DD' string for the date input.
    function toLocalDateString(date) {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + d;
    }
    // Highlight the quick button whose date matches the current due value.
    function syncDueQuickButtons() {
      const due = document.getElementById('task-due');
      if (!due) return;
      const today = toLocalDateString(new Date());
      const tomorrow = toLocalDateString(new Date(Date.now() + 86400000));
      document.querySelectorAll('.due-quick-btn').forEach(btn => {
        const target = Number(btn.dataset.days) === 0 ? today : tomorrow;
        btn.classList.toggle('active', due.value === target);
      });
    }
    document.querySelectorAll('.due-quick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const due = document.getElementById('task-due');
        const days = Number(btn.dataset.days) || 0;
        due.value = toLocalDateString(new Date(Date.now() + days * 86400000));
        syncDueQuickButtons();
        document.getElementById('task-input').focus();
      });
    });
    document.getElementById('task-due').addEventListener('change', syncDueQuickButtons);

    // Add button
    document.getElementById('add-btn').addEventListener('click', () => {
      const inp = document.getElementById('task-input');
      const due = document.getElementById('task-due');
      addTask(inp.value, due.value, document.getElementById('priority-select').value, document.getElementById('repeat-select').value);
      inp.value = '';
      due.value = '';
      document.getElementById('repeat-select').value = '';
      syncDueQuickButtons();
      inp.focus();
    });

    // Enter key
    document.getElementById('task-input').addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const due = document.getElementById('task-due');
        addTask(e.target.value, due.value, document.getElementById('priority-select').value, document.getElementById('repeat-select').value);
        e.target.value = '';
        due.value = '';
        document.getElementById('repeat-select').value = '';
        syncDueQuickButtons();
      }
    });

    // Filters
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFilter = btn.dataset.filter;
        render();
      });
    });

    // Priority filter: All / Low / Medium / High, works with the status
    // filter, live search and sort above.
    document.querySelectorAll('.priority-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.priority-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activePriority = btn.dataset.priority;
        render();
      });
    });

    // Sort select: newest / oldest / A–Z / due date / priority, working with the filters
    // and live search above.
    document.getElementById('sort-select').addEventListener('change', e => {
      sortOrder = e.target.value;
      render();
    });

    // Live search: filters tasks by title or priority text, together with the active filters
    document.getElementById('search-input').addEventListener('input', e => {
      searchQuery = e.target.value.trim().toLowerCase();
      render();
    });

    // Bulk select: ticking a task's checkbox adds/removes it from the
    // selection (without re-rendering, so the tick stays instant);
    // the bulk bar buttons then complete, delete, or clear them all.
    document.getElementById('task-list').addEventListener('change', e => {
      const box = e.target.closest('.bulk-check');
      if (!box) return;
      const id = Number(box.dataset.id);
      if (box.checked) selectedIds.add(id); else selectedIds.delete(id);
      const item = box.closest('.task-item');
      if (item) item.classList.toggle('selected', box.checked);
      updateBulkBar();
    });
    document.getElementById('bulk-complete-btn').addEventListener('click', bulkComplete);
    document.getElementById('bulk-delete-btn').addEventListener('click', bulkDelete);
    document.getElementById('bulk-clear-btn').addEventListener('click', () => {
      selectedIds.clear();
      render();
    });

    // Drag to reorder: a task can be dragged by its ⠿ handle (the item is
    // only made draggable from the handle, so text selection and the
    // sub-task inputs keep working). An accent line on the hovered task
    // shows whether the dragged task will land before or after it.
    // Dropping rewrites the stored task order and saves it, so the new
    // order persists; the sort switches to "Custom order" so what the
    // user just arranged is what stays on screen. Pinned tasks still
    // float to the top (see filtered()).
    let draggedId = null;
    const taskListEl = document.getElementById('task-list');
    taskListEl.addEventListener('mousedown', e => {
      const handle = e.target.closest('.drag-handle');
      const item = handle && handle.closest('.task-item');
      if (item) item.draggable = true;
    });
    taskListEl.addEventListener('dragstart', e => {
      const item = e.target.closest('.task-item');
      if (!item) return;
      draggedId = Number(item.dataset.id);
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', String(draggedId)); } catch {}
    });
    taskListEl.addEventListener('dragover', e => {
      if (draggedId === null) return;
      const item = e.target.closest('.task-item');
      if (!item || Number(item.dataset.id) === draggedId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = item.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      taskListEl.querySelectorAll('.drag-before, .drag-after').forEach(el => {
        if (el !== item) el.classList.remove('drag-before', 'drag-after');
      });
      item.classList.toggle('drag-before', !after);
      item.classList.toggle('drag-after', after);
    });
    taskListEl.addEventListener('drop', e => {
      if (draggedId === null) return;
      const item = e.target.closest('.task-item');
      if (!item) return;
      e.preventDefault();
      const targetId = Number(item.dataset.id);
      const after = item.classList.contains('drag-after');
      item.classList.remove('drag-before', 'drag-after');
      if (targetId === draggedId) return;
      const from = tasks.findIndex(t => t.id === draggedId);
      if (from === -1) return;
      const [moved] = tasks.splice(from, 1);
      let to = tasks.findIndex(t => t.id === targetId);
      if (to === -1) { tasks.splice(from, 0, moved); return; }
      if (after) to += 1;
      tasks.splice(to, 0, moved);
      sortOrder = 'custom';
      document.getElementById('sort-select').value = 'custom';
      save();
      render();
    });
    taskListEl.addEventListener('dragend', () => {
      draggedId = null;
      taskListEl.querySelectorAll('.task-item').forEach(el => {
        el.draggable = false;
        el.classList.remove('dragging', 'drag-before', 'drag-after');
      });
    });

    // Mark all complete: marks every pending task complete
    document.getElementById('mark-all-btn').addEventListener('click', markAllComplete);

    // Clear completed
    document.getElementById('clear-btn').addEventListener('click', clearCompleted);

    // Delete all tasks (with confirm prompt)
    document.getElementById('delete-all-btn').addEventListener('click', deleteAllTasks);

    // Export tasks as a plain-text download
    document.getElementById('export-btn').addEventListener('click', exportTasks);

    // Import tasks from a plain-text file (same format as Export):
    // the button opens the file picker; the chosen file is read and
    // its lines are added as new tasks, with a short count feedback.
    document.getElementById('import-btn').addEventListener('click', () => {
      document.getElementById('import-input').click();
    });
    document.getElementById('import-input').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const count = importTasksFromText(String(reader.result || ''));
        const btn = document.getElementById('import-btn');
        if (btn) {
          btn.textContent = count === 0 ? 'No tasks found in file' : `Imported ${count} task${count === 1 ? '' : 's'}`;
          setTimeout(() => { btn.textContent = 'Import Tasks'; }, 2500);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Undo the most recent delete, while the toast is shown
    document.getElementById('undo-btn').addEventListener('click', undoDelete);

    // Boot
    applyTheme(loadTheme());
    load();
    render();
    document.getElementById('task-input').focus();

// Pin to top, notes, tags, hide-completed toggle, CSV export.
try{hideCompleted=localStorage.getItem('taskr_hide_completed')==='1';}catch(e){}
function filtered(){let list=filteredBase(); if(hideCompleted&&activeFilter!=='completed'&&activeFilter!=='archived')list=list.filter(t=>!t.completed);
 return list.slice().sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0));}
function togglePin(id){const t=tasks.find(t=>t.id===id);if(t){t.pinned=!t.pinned;save();render();}}
function editNotes(id){const t=tasks.find(t=>t.id===id);if(!t)return;const v=prompt('Notes for this task:',t.notes||'');if(v!==null){t.notes=v.trim();save();render();}}
function toggleRepeat(id){const t=tasks.find(t=>t.id===id);if(!t)return;t.repeat=t.repeat===''?'daily':(t.repeat==='daily'?'weekly':'');save();render();}
function editTags(id){const t=tasks.find(t=>t.id===id);if(!t)return;const v=prompt('Tags (comma separated):',(t.tags||[]).join(', '));if(v!==null){t.tags=v.split(',').map(s=>s.trim().replace(/^#/,'')).filter(Boolean);save();render();}}
function syncHideBtn(){const b=document.getElementById('hide-completed-btn');if(b){b.textContent=hideCompleted?'Show completed':'Hide completed';b.setAttribute('aria-pressed',String(hideCompleted));b.classList.toggle('active',hideCompleted);}}
document.getElementById('hide-completed-btn')?.addEventListener('click',()=>{hideCompleted=!hideCompleted;try{localStorage.setItem('taskr_hide_completed',hideCompleted?'1':'0');}catch(e){}syncHideBtn();render();});
syncHideBtn(); render();
function exportCSV(){const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const rows=[['Title','Status','Priority','Due date','Created','Pinned','Tags','Notes','Repeat']];
 tasks.forEach(t=>rows.push([t.text,t.archived?'Archived':t.completed?'Completed':'Pending',t.priority||'Medium',t.dueDate||'',t.createdAt||'',t.pinned?'Yes':'No',(t.tags||[]).join('; '),t.notes||'',t.repeat||'']));
 const blob=new Blob([rows.map(r=>r.map(esc).join(',')).join('\n')+'\n'],{type:'text/csv'});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='taskr-tasks.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);}
document.getElementById('export-csv-btn')?.addEventListener('click',exportCSV);

