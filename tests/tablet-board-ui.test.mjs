import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { getFixtureBoardSnapshot, categories } from "../tablet-board/data-provider.mjs";
import {
  PIXELS_PER_HOUR,
  layoutTimedEvents,
  layoutDayEvents,
  parseTimeToMinutes,
  visibleAllDayItems,
} from "../tablet-board/calendar-layout.mjs";
import {
  DEFAULT_DISPLAY_SETTINGS,
  DISPLAY_SETTINGS_KEY,
  loadDisplaySettings,
  normalizeDisplaySettings,
  pixelsPerHourFor,
  resetDisplaySettings,
  saveDisplaySettings,
} from "../tablet-board/display-settings.mjs";
import {
  bindTaskDoubleTap,
  computePaneHourPixels,
  pathForRoute,
  routeFromPath,
  localDateKey,
  localTimeMinutes,
  startOfWeek,
  taskActionsForStatus,
  weekRange,
  zonedMidnightUtc,
} from "../tablet-board/view-helpers.mjs";

test("tablet board fixtures stay rich enough to exercise the household UI", () => {
  const snapshot = getFixtureBoardSnapshot();
  assert.ok(snapshot.tasks.length >= 12);
  assert.ok(Object.keys(categories).length >= 5);
  assert.ok(snapshot.tasks.some((task) => task.deadlineLabel === ""));
  assert.ok(snapshot.tasks.some((task) => task.deadlineLabel === "OVERDUE"));
  assert.ok(snapshot.tasks.some((task) => task.deadlineLabel === "TODAY"));
  assert.ok(snapshot.tasks.some((task) => task.pinned));
  assert.equal(snapshot.days.length, 2);
  assert.ok(snapshot.days[0].events.length >= 8);
  assert.ok(snapshot.days[1].events.length >= 5);
});

test("calendar layout preserves proportional time and minimum short-event height", () => {
  const [shortEvent, longEvent] = layoutTimedEvents([
    { id: "short", title: "Tiny", start: "10:00", end: "10:12", categoryId: "health" },
    { id: "long", title: "Long", start: "12:00", end: "13:30", categoryId: "work" },
  ]);

  assert.equal(parseTimeToMinutes("07:00"), 420);
  assert.equal(longEvent.height, PIXELS_PER_HOUR * 1.5);
  assert.ok(shortEvent.height > shortEvent.actualHeight);
  assert.equal(shortEvent.top, (10 * 60 / 60) * PIXELS_PER_HOUR);
});

test("calendar layout can scale visible-hour density without changing temporal order", () => {
  const [event] = layoutTimedEvents([
    { id: "morning", title: "Morning", start: "07:00", end: "08:00", categoryId: "home" },
  ], 56);

  assert.equal(event.top, 7 * 56);
  assert.equal(event.height, 56);
  assert.equal(pixelsPerHourFor({ ...DEFAULT_DISPLAY_SETTINGS, visibleHours: 12 }), 56);
});

test("overlapping timed events divide horizontal space", () => {
  const events = layoutTimedEvents([
    { id: "a", title: "A", start: "09:00", end: "10:00", categoryId: "work" },
    { id: "b", title: "B", start: "09:15", end: "09:45", categoryId: "home" },
    { id: "c", title: "C", start: "09:20", end: "09:55", categoryId: "health" },
  ]);

  assert.deepEqual(events.map((event) => event.columnIndex).sort(), [0, 1, 2]);
  assert.ok(events.every((event) => event.widthPercent <= 34));
});

test("all-day events expose two rows and summarize overflow", () => {
  const result = visibleAllDayItems([
    { id: "one" },
    { id: "two" },
    { id: "three" },
  ]);

  assert.equal(result.visible.length, 2);
  assert.equal(result.hiddenCount, 1);
});

test("display settings default, clamp, persist, and reset locally", () => {
  const storage = new Map();
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };

  assert.deepEqual(loadDisplaySettings(localStorage), DEFAULT_DISPLAY_SETTINGS);

  const saved = saveDisplaySettings({
    textScale: 500,
    taskSplitPercent: 35.64,
    visibleHours: 9,
    startHour: 30,
    todayWidthPercent: 90,
    categoryTint: "loud",
  }, localStorage);

  assert.deepEqual(saved, {
    textScale: 130,
    taskSplitPercent: 35.6,
    visibleHours: 8,
    startHour: 18,
    todayWidthPercent: 72,
    categoryTint: "medium",
  });
  assert.equal(JSON.parse(storage.get(DISPLAY_SETTINGS_KEY)).taskSplitPercent, 35.6);
  assert.deepEqual(loadDisplaySettings(localStorage), saved);
  assert.deepEqual(resetDisplaySettings(localStorage), DEFAULT_DISPLAY_SETTINGS);
  assert.equal(storage.has(DISPLAY_SETTINGS_KEY), false);
});

test("display settings clamp task width while preserving divider precision", () => {
  assert.equal(normalizeDisplaySettings({ taskSplitPercent: 29.94 }).taskSplitPercent, 30);
  assert.equal(normalizeDisplaySettings({ taskSplitPercent: 48.19 }).taskSplitPercent, 48);
  assert.equal(normalizeDisplaySettings({ taskSplitPercent: 42.37 }).taskSplitPercent, 42.4);
});

test("display settings preserve supported tablet defaults", () => {
  const settings = normalizeDisplaySettings({});
  assert.equal(settings.taskSplitPercent, 36);
  assert.equal(100 - settings.taskSplitPercent, 64);
  assert.equal(settings.todayWidthPercent, 62);
  assert.equal(settings.visibleHours, 8);
  assert.equal(settings.startHour, 7);
});

test("tablet routes support direct navigation and history targets", () => {
  assert.equal(routeFromPath("/tablet-board/"), "board");
  assert.equal(routeFromPath("/tablet-board/tasks"), "tasks");
  assert.equal(routeFromPath("/tablet-board/calendar/"), "calendar");
  assert.equal(routeFromPath("/tablet-board/knowledge"), "knowledge");
  assert.equal(routeFromPath("/tablet-board/missing"), "board");
  assert.equal(pathForRoute("tasks"), "/tablet-board/tasks");
});

test("board calendar hour scale is derived from the visible pane height", () => {
  assert.equal(computePaneHourPixels({ paneHeight: 736, visibleHours: 8 }), 80);
  assert.equal(computePaneHourPixels({ paneHeight: 736, visibleHours: 12 }), 53);
  assert.equal(computePaneHourPixels({ paneHeight: 260, visibleHours: 12 }), 44);
});

test("calendar week helpers use a seven day exclusive range", () => {
  const start = startOfWeek(new Date("2026-09-30T12:00:00Z"));
  assert.equal(weekRange(start).start, "2026-09-27");
  assert.equal(weekRange(start).endExclusive, "2026-10-04");
});

test("calendar boundaries and current day follow Darwin rather than UTC or browser locale", () => {
  const instant = new Date("2026-09-26T16:00:00Z"); // Sunday 01:30 in Darwin
  assert.equal(weekRange(startOfWeek(instant)).start, "2026-09-27");
  assert.equal(localDateKey(instant), "2026-09-27");
  assert.equal(localTimeMinutes(instant), 90);
  assert.equal(zonedMidnightUtc("2026-09-27"), "2026-09-26T14:30:00.000Z");
  assert.equal(zonedMidnightUtc("2026-10-04"), "2026-10-03T14:30:00.000Z");
});

test("task action policy matches the Tasks V0 lifecycle", () => {
  assert.deepEqual(taskActionsForStatus("open"), ["complete", "pin", "edit", "cancel"]);
  assert.deepEqual(taskActionsForStatus("completed"), ["pin", "edit"]);
  assert.deepEqual(taskActionsForStatus("cancelled"), ["pin", "edit"]);
  assert.deepEqual(taskActionsForStatus("unknown"), []);
});

test("double-tap completes open Tasks and Board cards but never terminal Tasks", () => {
  for (const [status, full, expected] of [
    ["open", true, true],
    ["completed", true, false],
    ["cancelled", true, false],
    ["open", false, true],
  ]) {
    const card = new EventTarget();
    const task = { status };
    let completed = 0;
    let cancelledClick = 0;
    bindTaskDoubleTap(card, task, {
      full,
      complete: received => { assert.equal(received, task); completed++; },
      cancelClick: () => { cancelledClick++; },
    });
    const event = new Event("dblclick", { cancelable: true });
    card.dispatchEvent(event);
    assert.equal(completed, Number(expected), `${status}, full=${full}`);
    assert.equal(cancelledClick, Number(expected));
    assert.equal(event.defaultPrevented, expected);
  }
});


test("tablet board refreshes its current projection every five minutes without interrupting staged writes", async () => {
  const source = await readFile(new URL("../tablet-board/board.mjs", import.meta.url), "utf8");
  assert.match(source, /AUTO_REFRESH_MS = 5 \* 60 \* 1000/);
  assert.match(source, /setInterval\(autoRefresh, AUTO_REFRESH_MS\)/);
  assert.match(source, /if \(state\.pendingMutation\) return/);
  assert.match(source, /loadTaskView\(\{ preserveControls: true \}\)/);
  assert.match(source, /loadKnowledgeView\(\{ preserveControls: true \}\)/);
});

test("spring gap renders two 30-minute pieces with no card in the missing hour", () => {
  const event = { id: "trip", starts_at: "2026-03-08T09:30:00Z", ends_at: "2026-03-08T10:30:00Z" };
  const pieces = layoutDayEvents([event], "2026-03-08", "America/Los_Angeles", 60);
  assert.deepEqual(pieces.map(p => [p.top, p.height, p.start, p.end, p.offset]), [
    [90, 30, "01:30", "02:00", "GMT-8"], [180, 30, "03:00", "03:30", "GMT-7"]
  ]);
  assert.ok(pieces.every(p => p.id === event.id && p.starts_at === event.starts_at && p.ends_at === event.ends_at));
  const [edge] = layoutDayEvents([{ ...event, starts_at: "2026-03-08T09:59:00Z", ends_at: "2026-03-08T10:00:00Z" }],
    "2026-03-08", "America/Los_Angeles", 60);
  assert.equal(edge.top + edge.height, 120, "minimum card height must not paint into the gap");
});

test("fall fold renders 90 elapsed minutes even when the clock advances only 30", () => {
  const event = { id: "fold", starts_at: "2026-11-01T08:15:00Z", ends_at: "2026-11-01T09:45:00Z" };
  const pieces = layoutDayEvents([event], "2026-11-01", "America/Los_Angeles", 60);
  assert.deepEqual(pieces.map(p => [p.top, p.height, p.widthPercent, p.offset]), [
    [60, 45, 50, "GMT-8"], [75, 45, 50, "GMT-7"],
  ]);
  assert.notEqual(pieces[0].leftPercent, pieces[1].leftPercent);
  assert.ok(pieces.every(p => p.id === event.id && p.starts_at === event.starts_at && p.ends_at === event.ends_at));
});

test("overnight placement clips at midnight on either side of a spring transition", () => {
  const events = [{ starts_at: "2026-03-08T07:00:00Z", ends_at: "2026-03-09T07:00:00Z" }];
  const render = day => layoutDayEvents(events, day, "America/Los_Angeles", 60);
  assert.deepEqual(render("2026-03-07").map(p => [p.top, p.height]), [[1380, 60]]);
  assert.deepEqual(render("2026-03-08").map(p => [p.top, p.height]), [[0, 120], [180, 1260]]);
  assert.deepEqual(render("2026-03-09"), []);
});

test("tablet clock and task disclosure do not rebuild the board", async () => {
  const source = await readFile(new URL("../tablet-board/board.mjs", import.meta.url), "utf8");
  const clock = source.slice(source.indexOf("function tickClock()"), source.indexOf("function renderDay("));
  assert.match(clock, /querySelectorAll\("\.now-line"\)/);
  assert.doesNotMatch(clock, /getBoardSnapshot|render\(/);
  assert.match(source, /60_000 - Date.now\(\) % 60_000/);
  const task = source.slice(source.indexOf("let clickTimer"), source.indexOf("bindTaskDoubleTap(card"));
  assert.match(task, /card.replaceWith\(next\)/);
  assert.match(task, /next.focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(task, /\brender\(\)/);
  const css = await readFile(new URL("../tablet-board/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.task-list\s*\{[^}]*grid-auto-rows:\s*max-content/);
  assert.match(css, /\.task-details\s*\{[^}]*background:\s*var\(--raised\)/);
});

test("changing server metadata alone cannot trigger dashboard redraw", async () => {
  const { boardContentKey } = await import("../tablet-board/view-helpers.mjs");
  const first = { now: "2027-01-01T01:00:00Z", metadata: { now: "2027-01-01T01:00:00Z", generated_at: "1" }, tasks: [{ title: "Keep reading" }], days: [] };
  const second = { ...first, now: "2027-01-01T01:05:00Z", metadata: { now: "2027-01-01T01:05:00Z", generated_at: "2" } };
  assert.equal(boardContentKey(first), boardContentKey(second));
  assert.notEqual(boardContentKey(first), boardContentKey({ ...second, tasks: [] }));
});
