const STORAGE_KEY = 'sticky_board_notes_v1';
const ZONES_KEY = 'sticky_board_zones_v1';
const FONT_KEY = 'sticky_board_font_v1';

let notes = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
let zoneNames = JSON.parse(localStorage.getItem(ZONES_KEY) || '["今日", "今週", "そのうち"]');
let isHandwriting = localStorage.getItem(FONT_KEY) === 'handwriting';
let editingId = null;
let selectedColor = 'yellow';

const board = document.getElementById('board');
const modalBg = document.getElementById('modal-bg');
const noteTextEl = document.getElementById('note-text');
const noteDueEl = document.getElementById('note-due');
const noteNotifyEl = document.getElementById('note-notify');
const fontBtn = document.getElementById('toggle-font');

// 初期フォント反映
function applyFontMode() {
  if (isHandwriting) {
    document.body.classList.add('handwriting');
    fontBtn.textContent = 'フォント切替: 手書き風';
  } else {
    document.body.classList.remove('handwriting');
    fontBtn.textContent = 'フォント切替: 標準';
  }
  renderNotes();
}

fontBtn.addEventListener('click', () => {
  isHandwriting = !isHandwriting;
  localStorage.setItem(FONT_KEY, isHandwriting ? 'handwriting' : 'standard');
  applyFontMode();
});

// 分ける欄のタイトル編集
document.querySelectorAll('.zone-title').forEach((el, idx) => {
  el.textContent = zoneNames[idx] || el.textContent;
  el.addEventListener('click', () => {
    const next = prompt('枠の名前を入力してください', zoneNames[idx]);
    if (next && next.trim()) {
      zoneNames[idx] = next.trim();
      el.textContent = zoneNames[idx];
      localStorage.setItem(ZONES_KEY, JSON.stringify(zoneNames));
    }
  });
});

// 通知権限リクエスト
async function requestNotifyPermission() {
  try {
    const LocalNotifications = window.Capacitor?.Plugins?.LocalNotifications;
    if (LocalNotifications) {
      await LocalNotifications.requestPermissions();
    }
  } catch (e) {
    console.log('Notification permission skipped:', e);
  }
}

// ローカル通知のスケジュール登録
async function scheduleNotification(note) {
  try {
    const LocalNotifications = window.Capacitor?.Plugins?.LocalNotifications;
    if (!LocalNotifications) return;

    const notifId = Math.abs(note.id % 2000000000);
    await LocalNotifications.cancel({ notifications: [{ id: notifId }] });

    if (!note.due || note.notify === 'none') return;

    const dueTime = new Date(note.due).getTime();
    if (isNaN(dueTime)) return;

    let offsetMs = 0;
    let label = '';
    if (note.notify === '10m') { offsetMs = 10 * 60 * 1000; label = '10分前'; }
    if (note.notify === '1h')  { offsetMs = 60 * 60 * 1000; label = '1時間前'; }
    if (note.notify === '1d')  { offsetMs = 24 * 60 * 60 * 1000; label = '前日'; }

    const triggerTime = dueTime - offsetMs;
    if (triggerTime <= Date.now()) return;

    await LocalNotifications.schedule({
      notifications: [{
        id: notifId,
        title: `📌 付箋リマインダー（${label}）`,
        body: note.text || '予定の時間です',
        schedule: { at: new Date(triggerTime) }
      }]
    });
  } catch (e) {
    console.log('Schedule failed:', e);
  }
}

function saveNotes() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

function formatDue(dueStr) {
  if (!dueStr) return '';
  const d = new Date(dueStr);
  if (isNaN(d.getTime())) return '';
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `⏰ ${m}/${day} ${hh}:${mm}`;
}

function renderNotes() {
  document.querySelectorAll('.note').forEach(n => n.remove());
  const now = Date.now();

  notes.forEach(note => {
    const el = document.createElement('div');
    el.className = `note ${note.color || 'yellow'}`;
    el.style.left = `${note.x}px`;
    el.style.top = `${note.y}px`;
    const deg = isHandwriting ? (note.angle || 0) : 0;
    el.style.transform = `rotate(${deg}deg)`;

    const textDiv = document.createElement('div');
    textDiv.textContent = note.text;
    el.appendChild(textDiv);

    if (note.due) {
      const dueDiv = document.createElement('div');
      const isOverdue = new Date(note.due).getTime() < now;
      dueDiv.className = `note-due ${isOverdue ? 'overdue' : ''}`;
      const notifyMark = note.notify && note.notify !== 'none' ? ' 🔔' : '';
      dueDiv.textContent = formatDue(note.due) + notifyMark;
      el.appendChild(dueDiv);
    }

    // ドラッグ＆タップ判定
    let startX, startY, origX, origY, moved = false;

    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      startX = e.clientX;
      startY = e.clientY;
      origX = note.x;
      origY = note.y;
      moved = false;
      el.style.zIndex = 30;
    });

    el.addEventListener('pointermove', (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
      note.x = Math.max(0, Math.min(board.clientWidth - 118, origX + dx));
      note.y = Math.max(0, Math.min(board.clientHeight - 78, origY + dy));
      el.style.left = `${note.x}px`;
      el.style.top = `${note.y}px`;
    });

    el.addEventListener('pointerup', (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      el.releasePointerCapture(e.pointerId);
      el.style.zIndex = '';
      if (moved) {
        saveNotes();
      } else {
        openModal(note);
      }
    });

    board.appendChild(el);
  });
}

// モーダル操作
function openModal(note = null) {
  editingId = note ? note.id : null;
  noteTextEl.value = note ? note.text : '';
  noteDueEl.value = note ? (note.due || '') : '';
  noteNotifyEl.value = note ? (note.notify || 'none') : 'none';
  selectedColor = note ? (note.color || 'yellow') : 'yellow';
  updateColorSelection();
  document.getElementById('btn-delete').style.display = note ? 'block' : 'none';
  modalBg.style.display = 'flex';
}

function updateColorSelection() {
  document.querySelectorAll('.color-opt').forEach(el => {
    el.classList.toggle('selected', el.dataset.color === selectedColor);
  });
}

document.querySelectorAll('.color-opt').forEach(el => {
  el.addEventListener('click', () => {
    selectedColor = el.dataset.color;
    updateColorSelection();
  });
});

document.getElementById('add-btn').addEventListener('click', () => openModal(null));
document.getElementById('btn-cancel').addEventListener('click', () => {
  modalBg.style.display = 'none';
});

document.getElementById('btn-save').addEventListener('click', async () => {
  const text = noteTextEl.value.trim();
  if (!text) {
    alert('メモ内容を入力してください');
    return;
  }
  await requestNotifyPermission();

  if (editingId) {
    const target = notes.find(n => n.id === editingId);
    if (target) {
      target.text = text;
      target.color = selectedColor;
      target.due = noteDueEl.value;
      target.notify = noteNotifyEl.value;
      await scheduleNotification(target);
    }
  } else {
    const newNote = {
      id: Date.now(),
      text,
      color: selectedColor,
      due: noteDueEl.value,
      notify: noteNotifyEl.value,
      x: Math.floor(board.clientWidth / 2 - 59),
      y: Math.floor(board.clientHeight * 0.6),
      angle: Math.floor(Math.random() * 5) - 2
    };
    notes.push(newNote);
    await scheduleNotification(newNote);
  }
  saveNotes();
  renderNotes();
  modalBg.style.display = 'none';
});

document.getElementById('btn-delete').addEventListener('click', async () => {
  if (!editingId) return;
  const target = notes.find(n => n.id === editingId);
  if (target) {
    target.notify = 'none';
    await scheduleNotification(target);
  }
  notes = notes.filter(n => n.id !== editingId);
  saveNotes();
  renderNotes();
  modalBg.style.display = 'none';
});

applyFontMode();
