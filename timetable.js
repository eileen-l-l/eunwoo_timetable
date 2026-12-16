const weekdays = ["월요일", "화요일", "수요일", "목요일", "금요일"];
const schedules = {
  weekly: { title: "주간 시간표", storageKey: "weekly-timetable.events" },
  vacation: { title: "방학 시간표", storageKey: "weekly-timetable.vacation-events" },
};
const timetableKey = "weekly-timetable.data";
const colors = new Map([
  ["blue", "파랑"], ["mint", "민트"], ["orange", "주황"], ["violet", "보라"],
  ["rose", "분홍"], ["yellow", "노랑"], ["green", "초록"], ["gray", "회색"],
]);
const colorKeys = [...colors.keys()];
const minutesPerHour = 60;
const defaultStart = 9 * minutesPerHour;
const defaultEnd = 20 * minutesPerHour;
const dragStep = 15;
const lastMinute = 24 * minutesPerHour - 1;

const grid = document.querySelector("#calendar-grid");
const calendarScroll = document.querySelector(".calendar-scroll");
const addButton = document.querySelector("#add-event");
const editor = document.querySelector("#editor");
const form = document.querySelector("#event-form");
const nameInput = document.querySelector("#event-name");
const dayOptions = document.querySelector("#event-days");
const colorOptions = document.querySelector("#event-colors");
const startInput = document.querySelector("#start-time");
const endInput = document.querySelector("#end-time");
const timeAnnouncement = document.querySelector("#time-announcement");
const deleteButton = document.querySelector("#delete-event");
const errorMessage = document.querySelector("#editor-error");
const announcement = document.querySelector("#announcement");
const storageMessage = document.querySelector("#storage-message");
const calendarHint = document.querySelector("#calendar-hint");
const scheduleButtons = document.querySelectorAll("[data-schedule]");
const todayDialog = document.querySelector("#today-summary");
const todayMessage = document.querySelector("#today-message");
const todayStatus = document.querySelector("#today-status");
const shareToday = document.querySelector("#share-today");
const openMessages = document.querySelector("#open-messages");
const koreanDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", weekday: "long",
});
let activeSchedule = "weekly";
let timetable = loadTimetable();
let events = timetable.schedules[activeSchedule];
let editingId = null;
let colorChanged = false;
let visibleHours;
let gesture = null;
let dragScrollFrame = 0;
let suppressClick = false;

function loadTimetable() {
  const state = { schedules: { weekly: [], vacation: [] }, colors: {} };
  try {
    const saved = localStorage.getItem(timetableKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed?.schedules?.weekly) && Array.isArray(parsed?.schedules?.vacation) && parsed.colors) {
        return parsed;
      }
      throw new Error("Invalid stored timetable");
    }
  } catch {
    storageMessage.textContent = "저장된 일정을 불러오지 못했습니다.";
  }
  for (const [schedule, { storageKey }] of Object.entries(schedules)) {
    try {
      const storedEvents = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(storedEvents)) state.schedules[schedule] = storedEvents;
    } catch {
      storageMessage.textContent = "일부 저장된 일정을 불러오지 못했습니다.";
    }
  }
  return state;
}

function saveEvents(nextEvents, feedback = errorMessage, nextColors = timetable.colors) {
  const nextTimetable = {
    schedules: { ...timetable.schedules, [activeSchedule]: nextEvents },
    colors: nextColors,
  };
  try {
    localStorage.setItem(timetableKey, JSON.stringify(nextTimetable));
  } catch {
    feedback.textContent = "이 브라우저에 일정을 저장할 수 없습니다.";
    return false;
  }

  timetable = nextTimetable;
  events = nextEvents;
  return true;
}

function academyName(name) {
  return name.trim().replace(/\s+/g, " ").normalize().toLowerCase();
}

function chosenColor(name) {
  const color = timetable.colors[academyName(name)];
  return colors.has(color) ? color : "auto";
}

function cardColor(name) {
  const chosen = chosenColor(name);
  if (chosen !== "auto") return chosen;
  let hash = 2166136261;
  for (const character of academyName(name)) {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  }
  return colorKeys[(hash >>> 0) % colorKeys.length];
}

function formatTime(minutes) {
  const hours = Math.floor(minutes / minutesPerHour);
  return [hours, minutes % minutesPerHour].map(value => String(value).padStart(2, "0")).join(":");
}

function buildTodaySummary(now) {
  const day = weekdays.indexOf(koreanDate.format(now));
  const todayEvents = events.filter(event => event.day === day).sort((first, second) => first.start - second.start);
  const lines = todayEvents.map(event => `${formatTime(event.start)}–${formatTime(event.end)} ${event.name}`);
  if (!lines.length) lines.push("오늘은 등록된 일정이 없어요.");
  return ["은우의 오늘 시간표", "", ...lines].join("\n");
}

document.querySelector("#open-today").addEventListener("click", () => {
  todayMessage.value = buildTodaySummary(new Date());
  todayMessage.rows = Math.min(9, todayMessage.value.split("\n").length + 1);
  document.querySelector("#today-label").textContent = `${schedules[activeSchedule].title} · 문자 미리보기`;
  const supportsShare = typeof navigator.share === "function";
  shareToday.hidden = !supportsShare;
  openMessages.hidden = supportsShare;
  todayStatus.textContent = supportsShare ? "공유 메뉴에서 메시지 앱을 선택하세요." : "요약을 복사해 문자에 붙여넣을 수 있어요.";
  todayDialog.showModal();
});

document.querySelector("#close-today").addEventListener("click", () => todayDialog.close());
document.querySelector("#copy-today").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(todayMessage.value);
    todayStatus.textContent = "오늘 시간표를 복사했어요.";
  } catch {
    todayMessage.focus();
    todayMessage.select();
    todayStatus.textContent = "선택된 내용을 복사해 문자에 붙여넣으세요.";
  }
});

shareToday.addEventListener("click", async () => {
  try {
    await navigator.share({ text: todayMessage.value });
  } catch (error) {
    if (error.name !== "AbortError") {
      openMessages.hidden = false;
      shareToday.hidden = true;
      todayStatus.textContent = "요약을 복사해 문자에 붙여넣을 수 있어요.";
    }
  }
});

function parseTime(value) {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(value.trim());
  if (!match) return NaN;
  const [, hours, minutes] = match.map(Number);
  if (hours > 23 || minutes > 59) return NaN;
  return hours * minutesPerHour + minutes;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderTimetable() {
  const gridStart = Math.floor(Math.min(defaultStart, ...events.map(event => event.start)) / minutesPerHour) * minutesPerHour;
  const gridEnd = Math.ceil(Math.max(defaultEnd, ...events.map(event => event.end)) / minutesPerHour) * minutesPerHour;
  const timeColumn = makeElement("div", "time-column");
  const dayColumns = weekdays.map(() => makeElement("div", "day-column"));
  timeColumn.setAttribute("aria-hidden", "true");

  const headings = weekdays.map(day => makeElement("div", "day-heading", day));
  const hourHeight = parseFloat(getComputedStyle(grid).getPropertyValue("--hour-height"));
  visibleHours = { start: gridStart, end: Math.min(gridEnd, lastMinute), hourHeight };

  dayColumns.forEach((column, day) => {
    column.dataset.day = day;
    const dayEvents = events.filter(event => event.day === day).sort((a, b) => a.start - b.start);

    for (let hour = gridStart; hour < gridEnd; hour += minutesPerHour) {
      if (day === 0) timeColumn.append(makeElement("div", "time-label", formatTime(hour)));

      const slot = makeElement("button", "slot", "+");
      const available = findOpenTime(dayEvents, hour, hour + minutesPerHour);
      slot.type = "button";
      slot.disabled = !available;
      if (available) {
        slot.setAttribute("aria-label", `${weekdays[day]} ${formatTime(available.start)} 일정 추가`);
        slot.addEventListener("click", () => openEditor({ day, ...available }));
      }
      column.append(slot);
    }

    dayEvents.forEach(event => {
      const time = `${formatTime(event.start)}–${formatTime(event.end)}`;
      const button = makeElement("button", "event");
      const height = (event.end - event.start) / minutesPerHour * hourHeight;
      button.type = "button";
      button.dataset.eventId = event.id;
      button.dataset.color = cardColor(event.name);
      const inset = Math.min(2, height / 10);
      button.style.top = `${(event.start - gridStart) / minutesPerHour * hourHeight + inset}px`;
      button.style.height = `${height - 2 * inset}px`;
      button.classList.toggle("compact", height < 40);
      button.setAttribute("aria-label", `${weekdays[day]} ${time} ${event.name} 수정`);
      button.title = `${event.name} · ${time}`;
      button.append(makeElement("span", "event-name", event.name), makeElement("span", "event-time", time));
      for (const edge of ["start", "end"]) {
        const handle = makeElement("span", `resize-handle resize-${edge}`);
        handle.dataset.resize = edge;
        handle.setAttribute("aria-hidden", "true");
        button.append(handle);
      }
      button.addEventListener("click", () => openEditor(event));
      column.append(button);
    });
  });

  timeColumn.append(makeElement("div", "time-label time-label-end", formatTime(gridEnd)));
  grid.replaceChildren(makeElement("div", "time-heading", "시간"), ...headings, timeColumn, ...dayColumns);
  document.querySelector("#event-count").textContent = `일정 ${events.length}개`;
  resetCalendarHint();
}

function resetCalendarHint() {
  calendarHint.textContent = events.length
    ? "카드를 끌어 이동하고, 위아래 끝을 끌어 시간을 조절하세요."
    : "빈 칸을 누르거나 드래그해 일정을 추가하세요.";
}

function overlaps({ day, start, end, id }) {
  return events.some(event => event.id !== id && event.day === day && event.start < end && start < event.end);
}

function findOpenTime(dayEvents, start, end) {
  for (const event of dayEvents) {
    if (event.end <= start || event.start >= end) continue;
    if (event.start > start) return { start, end: event.start };
    start = event.end;
    if (start >= end) return null;
  }
  return { start, end };
}

function openEditor(event = {}) {
  editingId = event.id ?? null;
  form.reset();
  colorChanged = false;
  errorMessage.textContent = "";
  timeAnnouncement.textContent = "";
  document.querySelector("#editor-title").textContent = editingId ? "일정 수정" : "일정 추가";
  document.querySelector("#save-event").textContent = editingId ? "변경 저장" : "저장";
  deleteButton.hidden = !editingId;
  nameInput.value = event.name ?? "";
  form.elements.color.value = chosenColor(nameInput.value);
  form.elements.day[event.day ?? 0].checked = true;
  startInput.value = formatTime(event.start ?? defaultStart);
  endInput.value = formatTime(Math.min(event.end ?? defaultStart + minutesPerHour, lastMinute));
  editor.showModal();
}

weekdays.forEach((day, index) => {
  const label = makeElement("label", "weekday-option");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.name = "day";
  checkbox.value = index;
  checkbox.setAttribute("aria-label", day);
  checkbox.setAttribute("aria-describedby", "editor-error");
  label.append(checkbox, makeElement("span", "", day[0]));
  dayOptions.append(label);
});
for (const [color, title] of [["auto", "자동"], ...colors]) {
  const label = makeElement("label", "color-option");
  label.dataset.color = color;
  label.title = title;
  const radio = document.createElement("input");
  radio.type = "radio";
  radio.name = "color";
  radio.value = color;
  radio.setAttribute("aria-label", title);
  const swatch = makeElement("span", "color-swatch", color === "auto" ? title : "");
  swatch.setAttribute("aria-hidden", "true");
  label.append(radio, swatch);
  colorOptions.append(label);
}
colorOptions.addEventListener("change", () => { colorChanged = true; });
nameInput.addEventListener("input", () => {
  if (!colorChanged) form.elements.color.value = chosenColor(nameInput.value);
});
scheduleButtons.forEach(button => button.addEventListener("click", () => {
  const schedule = button.dataset.schedule;
  if (schedule === activeSchedule) return;
  clearGesture();
  activeSchedule = schedule;
  events = timetable.schedules[schedule];
  const { title } = schedules[schedule];
  document.title = title;
  document.querySelector("#page-title").textContent = title;
  scheduleButtons.forEach(option => option.setAttribute("aria-pressed", String(option === button)));
  renderTimetable();
  announcement.textContent = `${title}를 표시했습니다.`;
}));
addButton.addEventListener("click", () => openEditor());
document.querySelector("#close-editor").addEventListener("click", () => editor.close());
document.querySelector("#cancel-editor").addEventListener("click", () => editor.close());
form.addEventListener("input", () => { errorMessage.textContent = ""; });

for (const input of [startInput, endInput]) {
  input.addEventListener("blur", () => {
    const time = parseTime(input.value);
    if (Number.isFinite(time)) input.value = formatTime(time);
  });
}

form.querySelectorAll("[data-time-step]").forEach(button => button.addEventListener("click", () => {
  const input = button.closest(".time-control").querySelector("input");
  const time = parseTime(input.value);
  if (!Number.isFinite(time)) {
    showTimeError(input);
    return;
  }
  const adjustment = Number(button.dataset.timeStep) * dragStep;
  input.value = formatTime(clamp(time + adjustment, 0, lastMinute));
  errorMessage.textContent = "";
  timeAnnouncement.textContent = `${input.labels[0].textContent} ${input.value}`;
}));

function showTimeError(input) {
  errorMessage.textContent = `${input.labels[0].textContent}을 24시간 형식으로 입력하세요. 예: 14:30`;
  input.focus();
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const name = nameInput.value.trim();
  const days = new FormData(form).getAll("day").map(Number);
  const start = parseTime(startInput.value);
  const end = parseTime(endInput.value);

  if (!name) {
    errorMessage.textContent = "일정 이름을 입력하세요.";
    nameInput.focus();
    return;
  }
  if (!days.length) {
    errorMessage.textContent = "요일을 하나 이상 선택하세요.";
    form.elements.day[0].focus();
    return;
  }
  const invalidTime = [startInput, endInput].find(input => !Number.isFinite(parseTime(input.value)));
  if (invalidTime) {
    showTimeError(invalidTime);
    return;
  }
  if (start >= end) {
    errorMessage.textContent = "종료 시간은 시작 시간보다 늦어야 합니다.";
    endInput.focus();
    return;
  }
  const conflictingDays = days.filter(day => overlaps({ day, start, end, id: editingId }));
  if (conflictingDays.length) {
    const labels = conflictingDays.map(day => weekdays[day]).join(", ");
    errorMessage.textContent = `${labels}에 시간이 겹치는 일정이 있습니다.`;
    startInput.focus();
    return;
  }

  const original = events.find(item => item.id === editingId);
  const primaryDay = days.includes(original?.day) ? original.day : days[0];
  const entries = days.map(day => ({
    id: day === primaryDay && editingId ? editingId : crypto.randomUUID(),
    name, day, start, end,
  }));
  const nextEvents = [...events.filter(item => item.id !== editingId), ...entries];
  const nextColors = Object.assign(Object.create(null), timetable.colors);
  if (colorChanged) {
    const key = academyName(name);
    const color = form.elements.color.value;
    if (colors.has(color)) nextColors[key] = color;
    else delete nextColors[key];
  }

  if (!saveEvents(nextEvents, errorMessage, nextColors)) return;
  editor.close();
  renderTimetable();
  const primaryEntry = entries.find(item => item.day === primaryDay);
  grid.querySelector(`[data-event-id="${primaryEntry.id}"]`).focus();
  announcement.textContent = entries.length > 1
    ? `${entries.length}개 요일에 일정을 저장했습니다.`
    : editingId ? "일정을 수정했습니다." : "일정을 추가했습니다.";
});

deleteButton.addEventListener("click", () => {
  if (!window.confirm("이 일정을 삭제할까요?")) return;
  if (!saveEvents(events.filter(event => event.id !== editingId))) return;
  editor.close();
  renderTimetable();
  addButton.focus();
  announcement.textContent = "일정을 삭제했습니다.";
});

function snap(minutes) {
  return Math.round(minutes / dragStep) * dragStep;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function timeAt(clientY, column) {
  return visibleHours.start + (clientY - column.getBoundingClientRect().top) / visibleHours.hourHeight * minutesPerHour;
}

function selectionAt(pointer) {
  const { entry, edge, column, x, originTime, anchor } = gesture;
  const { start: first, end: last } = visibleHours;
  const pointerTime = timeAt(pointer.clientY, column);
  const minutesMoved = snap(pointerTime - originTime);
  const day = Number(column.dataset.day);

  if (!entry) {
    const endPoint = clamp(snap(pointerTime), first, last);
    const start = Math.min(anchor, endPoint);
    return { day, start, end: Math.min(last, Math.max(anchor, endPoint, start + dragStep)) };
  }

  const duration = entry.end - entry.start;
  const minimumDuration = Math.min(duration, dragStep);
  if (edge === "start") {
    return { ...entry, start: clamp(entry.start + minutesMoved, first, entry.end - minimumDuration) };
  }
  if (edge === "end") {
    return { ...entry, end: clamp(entry.end + minutesMoved, entry.start + minimumDuration, last) };
  }

  const gutter = grid.querySelector(".time-column").getBoundingClientRect();
  const targetX = pointer.clientX >= gutter.left ? Math.max(pointer.clientX, gutter.right + 1) : pointer.clientX;
  const targetColumn = document.elementFromPoint(targetX, pointer.clientY)?.closest(".day-column");
  if (!targetColumn && Math.abs(pointer.clientX - x) >= 5) return null;
  const start = clamp(entry.start + minutesMoved, first, last - duration);
  return { ...entry, day: Number((targetColumn ?? column).dataset.day), start, end: start + duration };
}

grid.addEventListener("pointerdown", pointer => {
  if (!pointer.isPrimary || pointer.button !== 0 || gesture) return;
  suppressClick = false;
  const column = pointer.target.closest(".day-column");
  const button = pointer.target.closest(".event");
  const slot = pointer.target.closest(".slot");
  if (!column || (!button && (!slot || slot.disabled))) return;

  const originTime = timeAt(pointer.clientY, column);
  gesture = {
    pointerId: pointer.pointerId,
    column,
    button,
    entry: button ? events.find(event => event.id === button.dataset.eventId) : null,
    edge: pointer.target.dataset.resize,
    x: pointer.clientX,
    y: pointer.clientY,
    originTime,
    anchor: clamp(snap(originTime), visibleHours.start, snap(visibleHours.end) - dragStep),
    preview: null,
  };
});

window.addEventListener("pointermove", pointer => {
  if (gesture?.pointerId !== pointer.pointerId) return;
  if (!gesture.preview) {
    if (Math.hypot(pointer.clientX - gesture.x, pointer.clientY - gesture.y) < 5) return;
    suppressClick = true;
    grid.setPointerCapture(pointer.pointerId);
    grid.classList.add("dragging");
    gesture.button?.classList.add("drag-source");
    gesture.preview = makeElement("div", "drag-preview");
    if (gesture.entry) gesture.preview.dataset.color = cardColor(gesture.entry.name);
    gesture.preview.setAttribute("aria-hidden", "true");
  }

  gesture.pointer = pointer;
  updateDragPreview(pointer);
  if (!dragScrollFrame) dragScrollFrame = requestAnimationFrame(scrollDuringDrag);
});

function updateDragPreview(pointer) {
  const selection = selectionAt(pointer);
  const preview = gesture.preview;
  preview.hidden = !selection;
  if (!selection) return;

  const target = grid.querySelector(`[data-day="${selection.day}"]`);
  if (preview.parentElement !== target) target.append(preview);
  preview.style.top = `${(selection.start - visibleHours.start) / minutesPerHour * visibleHours.hourHeight}px`;
  preview.style.height = `${(selection.end - selection.start) / minutesPerHour * visibleHours.hourHeight}px`;
  preview.textContent = `${formatTime(selection.start)}–${formatTime(selection.end)}`;
  preview.classList.toggle("drag-conflict", overlaps(selection));
}

function edgeSpeed(position, start, end) {
  const margin = 56;
  if (position < start - margin || position > end + margin) return 0;
  if (position < start + margin) return -clamp((start + margin - position) / 4, 0, 14);
  if (position > end - margin) return clamp((position - end + margin) / 4, 0, 14);
  return 0;
}

function scrollDuringDrag() {
  dragScrollFrame = 0;
  if (!gesture?.preview) return;

  const { pointer, entry, edge } = gesture;
  const bounds = calendarScroll.getBoundingClientRect();
  const previousLeft = calendarScroll.scrollLeft;
  const previousY = window.scrollY;
  if (entry && !edge && pointer.clientY >= bounds.top && pointer.clientY <= bounds.bottom) {
    const gutterRight = grid.querySelector(".time-column").getBoundingClientRect().right;
    calendarScroll.scrollLeft += edgeSpeed(pointer.clientX, gutterRight, bounds.right);
  }
  if (pointer.clientX >= bounds.left && pointer.clientX <= bounds.right) {
    const verticalSpeed = edgeSpeed(pointer.clientY, 0, window.innerHeight);
    if (verticalSpeed) window.scrollBy({ top: verticalSpeed, behavior: "instant" });
  }
  if (calendarScroll.scrollLeft !== previousLeft || window.scrollY !== previousY) {
    updateDragPreview(pointer);
    dragScrollFrame = requestAnimationFrame(scrollDuringDrag);
  }
}

function clearGesture() {
  cancelAnimationFrame(dragScrollFrame);
  dragScrollFrame = 0;
  gesture?.preview?.remove();
  gesture?.button?.classList.remove("drag-source");
  const pointerId = gesture?.pointerId;
  grid.classList.remove("dragging");
  gesture = null;
  if (pointerId !== undefined && grid.hasPointerCapture(pointerId)) grid.releasePointerCapture(pointerId);
}

window.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !gesture?.preview) return;
  event.preventDefault();
  clearGesture();
  announcement.textContent = "드래그 편집을 취소했습니다.";
});

window.addEventListener("pointerup", pointer => {
  if (gesture?.pointerId !== pointer.pointerId) return;
  const selection = gesture.preview ? selectionAt(pointer) : null;
  const original = gesture.entry;
  clearGesture();
  if (!selection) return;

  if (overlaps(selection)) {
    calendarHint.textContent = "같은 요일에 시간이 겹치는 일정이 있습니다.";
    announcement.textContent = calendarHint.textContent;
    return;
  }
  if (!original) {
    resetCalendarHint();
    openEditor(selection);
    return;
  }
  if (selection.day === original.day && selection.start === original.start && selection.end === original.end) return;

  const nextEvents = events.map(event => event.id === selection.id ? selection : event);
  if (!saveEvents(nextEvents, calendarHint)) {
    announcement.textContent = calendarHint.textContent;
    return;
  }
  renderTimetable();
  grid.querySelector(`[data-event-id="${selection.id}"]`).focus({ preventScroll: true });
  announcement.textContent = "일정을 수정했습니다.";
});

window.addEventListener("pointercancel", pointer => {
  if (gesture?.pointerId === pointer.pointerId) clearGesture();
});

grid.addEventListener("lostpointercapture", pointer => {
  if (gesture?.pointerId === pointer.pointerId && pointer.target === grid) clearGesture();
});

grid.addEventListener("click", event => {
  if (suppressClick && event.detail > 0) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

renderTimetable();
