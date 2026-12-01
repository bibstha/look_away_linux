// Timer rules and configuration parsing, free of QML so tests can run them under
// Node with a deterministic clock. Every `now` is milliseconds on the service's
// own clock (see advanceClock), and durations are milliseconds.

var SECOND = 1000
var MINUTE = 60 * SECOND
var HOUR = 60 * MINUTE
var DAY = 24 * HOUR
var WEEK = 7 * DAY

var SKIP_DELAY = 5 * SECOND
var SNOOZE_MINUTES = [1, 5, 15]
// The longest stretch one clock step may count. A longer gap between ticks means
// the machine slept, and sleep is not work time.
var MAX_CLOCK_STEP = 5 * SECOND
// Saved state older than this belongs to an earlier session, not a shell restart.
var MAX_RESTORE_AGE = 2 * MINUTE

var UNITS = {
  ms: 1, msec: 1, msecs: 1, millisecond: 1, milliseconds: 1,
  s: SECOND, sec: SECOND, secs: SECOND, second: SECOND, seconds: SECOND,
  m: MINUTE, min: MINUTE, mins: MINUTE, minute: MINUTE, minutes: MINUTE,
  h: HOUR, hr: HOUR, hrs: HOUR, hour: HOUR, hours: HOUR,
  d: DAY, day: DAY, days: DAY,
  w: WEEK, week: WEEK, weeks: WEEK
}

function defaultConfig() {
  return {
    work_duration: 30 * MINUTE,
    short_break: 30 * SECOND,
    long_break: 3 * MINUTE,
    long_break_every: 4,
    warning_before: 60 * SECOND,
    warning_duration: 8 * SECOND,
    posture_every: 10 * MINUTE,
    posture_duration: 5 * SECOND,
    stretches: true
  }
}

// "30m" or "1h 30m"; null for anything else, including a bare number.
function parseDuration(text) {
  var value = String(text).trim()
  if (!/^(\d+\s*[a-z]+\s*)+$/.test(value)) return null
  var total = 0
  var pattern = /(\d+)\s*([a-z]+)/g
  var match
  while ((match = pattern.exec(value)) !== null) {
    if (!Object.prototype.hasOwnProperty.call(UNITS, match[2])) return null
    total += Number(match[1]) * UNITS[match[2]]
  }
  return total
}

function isDurationKey(key) {
  return key === "work_duration" || key === "short_break" || key === "long_break"
    || key === "warning_before" || key === "warning_duration"
    || key === "posture_every" || key === "posture_duration"
}

var BOOLEANS = { "true": true, yes: true, on: true, "false": false, no: false, off: false }

// The names the configuration uses for each move, which are clearer than the frame file names.
var STRETCH_NAMES = {
  pelvic_tilt: "tilt", heel_raises: "heel", side_bends: "side", shoulder_rolls: "rolls",
  chin_tucks: "chin", hip_flexor: "hip", hamstring: "ham", march: "march",
  belly_draw_in: "drawin", ribs_down_exhale: "exhale", glute_squeeze: "squeeze", pelvic_floor_lift: "floorlift",
  single_leg_stand: "oneleg", slow_knee_lift: "kneelift", wall_flat_back: "wallback", wall_dead_bug: "wallbug",
  shallow_wall_sit: "wallsit", mini_squat: "squat", wall_plank: "wallplank", suitcase_hold: "suitcase"
}

// true, false, or the moves to use: "pelvic_tilt, chin_tucks" or "[pelvic_tilt, chin_tucks]".
// "core" stands for every core move, and can be mixed with names: "core, hip_flexor".
function parseStretches(value) {
  if (Object.prototype.hasOwnProperty.call(BOOLEANS, value)) return { value: BOOLEANS[value] }
  var names = value.replace(/^\[(.*)\]$/, "$1").split(",").map(function (n) { return n.trim() })
  var keys = []
  for (var i = 0; i < names.length; i++) {
    var add = names[i] === "core" ? CORE_STRETCHES
      : Object.prototype.hasOwnProperty.call(STRETCH_NAMES, names[i]) ? [STRETCH_NAMES[names[i]]] : null
    if (add === null) {
      return { error: "Unknown stretch: " + (names[i] || "(empty)") + ". Use true, false, core or names from docs/exercises.md" }
    }
    for (var j = 0; j < add.length; j++) if (keys.indexOf(add[j]) < 0) keys.push(add[j])
  }
  return { value: keys }
}

function stripValue(raw) {
  var value = raw.replace(/\s+#.*$/, "").trim()
  var quoted = value.match(/^(["'])(.*)\1$/)
  return quoted ? quoted[2] : value
}

// The flat `key: value` subset of YAML the configuration uses. Returns
// { config } or { error }; a key left out inherits its default.
function parseConfig(text) {
  var config = defaultConfig()
  var seen = {}
  var lines = String(text === null || text === undefined ? "" : text).split(/\r?\n/)
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (line === "" || line === "---" || line.charAt(0) === "#") continue
    var match = line.match(/^([a-z_]+):\s*(.*)$/)
    if (!match) return { error: "Invalid configuration on line " + (i + 1) }
    var key = match[1]
    if (!Object.prototype.hasOwnProperty.call(config, key)) return { error: "Unknown setting: " + key }
    if (seen[key]) return { error: "Duplicate setting: " + key }
    seen[key] = true
    var value = stripValue(match[2])
    if (key === "stretches") {
      var stretches = parseStretches(value)
      if (stretches.error) return stretches
      config.stretches = stretches.value
    } else if (isDurationKey(key)) {
      var duration = parseDuration(value)
      if (duration === null) return { error: key + " must be a duration such as 30s or 20m" }
      config[key] = duration
    } else {
      if (!/^\d+$/.test(value)) return { error: key + " must be a whole number" }
      config[key] = Number(value)
    }
  }
  var bounded = ["work_duration", "short_break", "long_break"]
  for (var b = 0; b < bounded.length; b++) {
    if (config[bounded[b]] < SECOND || config[bounded[b]] > WEEK) {
      return { error: bounded[b] + " must be at least one second and at most 7 days" }
    }
  }
  if (config.warning_before > WEEK || config.warning_duration > 60 * SECOND) {
    return { error: "warning_before must be at most 7 days; warning_duration must be at most 60 seconds" }
  }
  if (config.posture_every > WEEK || config.posture_duration > 60 * SECOND) {
    return { error: "posture_every must be at most 7 days; posture_duration must be at most 60 seconds" }
  }
  if (config.posture_every > 0 && config.posture_duration >= config.posture_every) {
    return { error: "posture_duration must be shorter than posture_every" }
  }
  return { config: config }
}

function advanceClock(clock, lastWall, wall) {
  var step = wall - lastWall
  if (step < 0 || step > MAX_CLOCK_STEP) step = 0
  return clock + step
}

// The posture nudge counts work time only: it starts over with every work session
// and on resume, so a break or a pause never leads straight into one.
function resetPosture(timer, now) {
  timer.postureAt = now + timer.config.posture_every
}

function createTimer(config, now) {
  return {
    config: config,
    phase: "work",
    deadline: now + config.work_duration,
    enabled: true,
    stopped: false,
    paused: config.work_duration,
    completed: 0,
    total: config.work_duration,
    pendingBreak: null,
    postureAt: now + config.posture_every,
    shown: { short_break: 0, long_break: 0 },
    stretch: 0
  }
}

function nextBreak(timer) {
  if (timer.pendingBreak) return timer.pendingBreak
  var every = timer.config.long_break_every
  return every > 0 && timer.completed >= every - 1 ? "long_break" : "short_break"
}

function startWork(timer, now) {
  timer.phase = "work"
  timer.pendingBreak = null
  timer.total = timer.config.work_duration
  timer.deadline = now + timer.total
  timer.paused = timer.total
  resetPosture(timer, now)
}

function startBreak(timer, phase, now) {
  timer.enabled = true
  timer.pendingBreak = null
  // Each break takes the next stretch in its rotation, so none repeats until all have shown.
  timer.stretch = timer.shown[phase]
  timer.shown[phase] += 1
  timer.phase = phase
  timer.total = phase === "long_break" ? timer.config.long_break : timer.config.short_break
  timer.deadline = now + timer.total
}

// A late tick starts the next phase from `now`, so a break is never skipped.
function tick(timer, now) {
  if (!timer.enabled) return
  var every = timer.config.posture_every
  if (every > 0 && now >= timer.postureAt + timer.config.posture_duration) {
    timer.postureAt += Math.ceil((now - timer.postureAt - timer.config.posture_duration + 1) / every) * every
  }
  if (now < timer.deadline) return
  if (timer.phase === "work") {
    startBreak(timer, nextBreak(timer), now)
    return
  }
  timer.completed = timer.phase === "long_break" ? 0 : timer.completed + 1
  startWork(timer, now)
}

function setEnabled(timer, enabled, now) {
  if (timer.enabled === enabled) return
  if (!enabled) {
    if (timer.phase !== "work") startWork(timer, now)
    timer.paused = Math.max(0, timer.deadline - now)
  } else {
    timer.deadline = now + timer.paused
    resetPosture(timer, now)
  }
  timer.enabled = enabled
}

// Off until start(): no countdown and no breaks, and a fresh session afterwards.
function stop(timer, now) {
  startWork(timer, now)
  timer.completed = 0
  timer.enabled = false
  timer.stopped = true
}

function start(timer, now) {
  startWork(timer, now)
  timer.completed = 0
  timer.enabled = true
  timer.stopped = false
}

function status(timer, now) {
  var remaining = timer.enabled ? Math.max(0, timer.deadline - now) : timer.paused
  var seconds = Math.ceil(remaining / SECOND)
  var elapsed = Math.max(0, timer.total - remaining)
  var skipWait = Math.max(0, SKIP_DELAY - elapsed)
  var inWork = timer.phase === "work"
  var config = timer.config
  var warning = timer.enabled && inWork
    && timer.total > config.warning_before
    && remaining <= config.warning_before
    && remaining > Math.max(0, config.warning_before - config.warning_duration)
  var label
  if (timer.stopped) label = "Off"
  else if (!timer.enabled) label = "Paused"
  else if (seconds > 60 && inWork) label = String(Math.ceil(seconds / 60))
  else label = String(seconds)
  return {
    enabled: timer.enabled,
    stopped: timer.stopped,
    phase: timer.phase,
    remaining_seconds: seconds,
    label: label,
    completed_short_breaks: timer.completed,
    next_break: nextBreak(timer),
    total_seconds: Math.floor(timer.total / SECOND),
    warning: warning,
    // Never alongside the heads-up or the final countdown before a break.
    posture: timer.enabled && inWork && !warning
      && config.posture_every > 0
      && remaining > SKIP_DELAY
      && now >= timer.postureAt
      && now < timer.postureAt + config.posture_duration,
    skip_wait_seconds: Math.ceil(skipWait / SECOND),
    skip_allowed: timer.enabled && !inWork && skipWait === 0,
    stretch: timer.enabled && !inWork ? breakStretch(timer, timer.total - remaining) : null
  }
}

function snooze(timer, minutes, now) {
  if (SNOOZE_MINUTES.indexOf(minutes) === -1) return false
  var extra = minutes * MINUTE
  if (timer.phase === "work") {
    timer.deadline += extra
    timer.paused += extra
    timer.total += extra
    return true
  }
  if (!status(timer, now).skip_allowed) return false
  timer.pendingBreak = timer.phase
  timer.phase = "work"
  timer.total = extra
  timer.deadline = now + extra
  timer.paused = extra
  resetPosture(timer, now)
  return true
}

function skip(timer, now) {
  if (!status(timer, now).skip_allowed) return false
  startWork(timer, now)
  return true
}

function reload(timer, config, now) {
  timer.config = config
  timer.completed = 0
  startWork(timer, now)
}

// One command from the menu, the break screen or IPC. Returns an error message,
// or "" on success. `reload` is the service's, since it has to read the file.
function act(timer, command, now) {
  var parts = String(command).split(" ")
  if (parts[0] === "start") { start(timer, now); return "" }
  if (parts[0] === "stop") { stop(timer, now); return "" }
  if (timer.stopped) return "Look Away is stopped. Start it first."
  switch (parts[0]) {
    case "short-break": startBreak(timer, "short_break", now); return ""
    case "long-break": startBreak(timer, "long_break", now); return ""
    case "pause": setEnabled(timer, false, now); return ""
    case "resume": setEnabled(timer, true, now); return ""
    case "toggle": setEnabled(timer, !timer.enabled, now); return ""
    case "skip":
      return skip(timer, now) ? "" : "Skip becomes available after five seconds of a break"
    case "snooze":
      return snooze(timer, Number(parts[1]), now) ? "" : "Choose 1, 5 or 15 minutes. During breaks, wait five seconds first."
    default:
      return "Unknown command"
  }
}

// What a restarted shell needs, with times relative to the moment of saving.
function snapshot(timer, now, wall) {
  return {
    saved_at: wall,
    phase: timer.phase,
    enabled: timer.enabled,
    remaining: timer.enabled ? Math.max(0, timer.deadline - now) : timer.paused,
    paused: timer.paused,
    completed: timer.completed,
    total: timer.total,
    pending_break: timer.pendingBreak,
    posture_in: Math.max(0, timer.postureAt - now),
    shown: timer.shown,
    stretch: timer.stretch
  }
}

function isPhase(phase) {
  return phase === "work" || phase === "short_break" || phase === "long_break"
}

function isBreak(phase) {
  return phase === "short_break" || phase === "long_break"
}

function isTime(value) {
  return typeof value === "number" && isFinite(value) && value >= 0
}

// A timer from saved text, or null when it is unusable or too old.
function restore(text, config, now, wall) {
  var saved
  try {
    saved = JSON.parse(text)
  } catch (e) {
    return null
  }
  if (!saved || typeof saved !== "object" || !isPhase(saved.phase)) return null
  if (typeof saved.enabled !== "boolean") return null
  if (!isTime(saved.saved_at) || !isTime(saved.remaining) || !isTime(saved.paused)) return null
  if (!isTime(saved.completed) || !isTime(saved.total)) return null
  if (saved.pending_break !== null && !isBreak(saved.pending_break)) return null
  var age = wall - saved.saved_at
  if (age < 0 || age > MAX_RESTORE_AGE) return null
  // State saved before posture nudges existed starts a fresh posture interval.
  var postureIn = isTime(saved.posture_in) ? Math.min(saved.posture_in, config.posture_every) : config.posture_every
  return {
    config: config,
    phase: saved.phase,
    deadline: now + saved.remaining,
    enabled: saved.enabled,
    stopped: false,
    paused: saved.paused,
    completed: saved.completed,
    total: saved.total,
    pendingBreak: saved.pending_break,
    postureAt: now + postureIn,
    // State saved before stretches existed starts both rotations from the top.
    shown: saved.shown && isTime(saved.shown.short_break) && isTime(saved.shown.long_break)
      ? { short_break: saved.shown.short_break, long_break: saved.shown.long_break }
      : { short_break: 0, long_break: 0 },
    stretch: isTime(saved.stretch) ? saved.stretch : 0
  }
}

// Stretches shown during breaks. None arches the lower back, so the set suits anterior pelvic tilt.
// Each plan is a sequence of moves to a pose (`to`, over `d` seconds) and holds, repeated `reps` times.
// `poses` maps each pose to [figure position from 0 (start) to 1 (the hold), mirrored]; the figure for the
// other side of a move is the same frames flipped. Rolls are a circle of FIGURE_CYCLE frames instead.
var FIGURE_FRAMES = 12
var FIGURE_CYCLE = 16
var DEMO_SECONDS = 7

function reps(n, steps) { return { reps: n, seq: steps } }

var KNEE_LIFT = [{ to: 1, d: 1.5, say: "Draw in, lift one knee slowly" }, { hold: 1.5, say: "Keep your pelvis still" }, { to: 0, d: 1.5, say: "Lower slowly" }, { to: 2, d: 1.5, say: "Now the other knee" }, { hold: 1.5, say: "Keep your pelvis still" }, { to: 0, d: 1.5, say: "Lower slowly" }]
var WALL_BACK = [{ to: 1, d: 1, say: "Draw in, press your lower back to the wall" }, { hold: 5, say: "Hold, keep breathing" }, { to: 0, d: 1, say: "Release" }, { hold: 0.5, say: "Release" }]

var STRETCHES = {
  tilt: {
    name: "Standing pelvic tilt", area: "Pelvis", poses: [[0, 0], [1, 0]],
    how: "Soften your knees, draw your belly button in, then tuck your tailbone under.",
    short: { dose: "5 \u00d7 3 s", plan: reps(5, [{ to: 1, d: 1, say: "Draw in, tuck your tailbone under" }, { hold: 3, say: "Hold, breathe" }, { to: 0, d: 1, say: "Release" }, { hold: 0.5, say: "Release" }]) },
    long: { dose: "10 \u00d7 3 s", plan: reps(10, [{ to: 1, d: 1, say: "Draw in, tuck your tailbone under" }, { hold: 3, say: "Hold, breathe" }, { to: 0, d: 1, say: "Release" }, { hold: 0.5, say: "Release" }]) }
  },
  heel: {
    name: "Heel raises", area: "Calves", poses: [[0, 0], [1, 0]],
    how: "Hands on a wall, rise onto your toes, lower slowly.",
    short: { dose: "15 times", plan: reps(15, [{ to: 1, d: 0.6, say: "Rise onto your toes" }, { hold: 0.3, say: "Up" }, { to: 0, d: 0.7, say: "Lower slowly" }, { hold: 0.2, say: "Lower slowly" }]) }
  },
  side: {
    name: "Side bends", area: "Sides", poses: [[0, 0], [1, 0], [1, 1]],
    how: "Stand tall and slide one hand down the side of your leg.",
    short: { dose: "10 s each side", plan: reps(1, [{ to: 1, d: 1.5, say: "Slide one hand down", side: "Side 1" }, { hold: 8, say: "Hold, breathe", side: "Side 1" }, { to: 0, d: 1.5, say: "Back to the middle" }, { to: 2, d: 1.5, say: "Now the other side", side: "Side 2" }, { hold: 8, say: "Hold, breathe", side: "Side 2" }, { to: 0, d: 1.5, say: "Back to the middle" }]) }
  },
  rolls: {
    name: "Shoulder rolls", area: "Shoulders", cycle: true,
    how: "Roll your shoulders up, back and down.",
    short: { dose: "6 slow rolls", plan: reps(6, [{ to: 1, d: 0.8, say: "Up toward your ears" }, { to: 2, d: 0.7, say: "Back" }, { to: 3, d: 0.7, say: "And down" }, { to: 0, d: 0.6, say: "And down" }]) },
    long: { dose: "20 slow rolls", plan: reps(20, [{ to: 1, d: 0.8, say: "Up toward your ears" }, { to: 2, d: 0.7, say: "Back" }, { to: 3, d: 0.7, say: "And down" }, { to: 0, d: 0.6, say: "And down" }]) }
  },
  chin: {
    name: "Chin tucks", area: "Neck", poses: [[0, 0], [1, 0]],
    how: "Draw your chin straight back, keeping your eyes level.",
    short: { dose: "5 \u00d7 3 s", plan: reps(5, [{ to: 1, d: 0.8, say: "Draw your chin back" }, { hold: 3, say: "Hold" }, { to: 0, d: 0.8, say: "Release" }, { hold: 0.6, say: "Release" }]) },
    long: { dose: "10 \u00d7 3 s", plan: reps(10, [{ to: 1, d: 0.8, say: "Draw your chin back" }, { hold: 3, say: "Hold" }, { to: 0, d: 0.8, say: "Release" }, { hold: 0.6, say: "Release" }]) }
  },
  hip: {
    name: "Hip-flexor stretch", area: "Hip flexor", poses: [[0, 0], [1, 0], [0, 1], [1, 1]],
    how: "Hold the desk, step one foot back, tuck your hips, shift forward.",
    long: { dose: "20 s each side", plan: reps(1, [{ to: 1, d: 2, say: "Tuck your hips, shift forward", side: "Side 1" }, { hold: 20, say: "Hold, keep your tailbone tucked", side: "Side 1" }, { to: 0, d: 2, say: "Ease back" }, { to: 2, d: 2, say: "Swap legs" }, { to: 3, d: 2, say: "Tuck your hips, shift forward", side: "Side 2" }, { hold: 20, say: "Hold, keep your tailbone tucked", side: "Side 2" }, { to: 2, d: 2, say: "Ease back" }, { hold: 8, say: "Shake out your legs" }]) }
  },
  ham: {
    name: "Hamstring stretch", area: "Hamstring", poses: [[0, 0], [1, 0], [0, 1], [1, 1]],
    how: "Heel on a low step, knee straight, hinge forward from the hips.",
    long: { dose: "20 s each side", plan: reps(1, [{ to: 1, d: 2, say: "Hinge forward from your hips", side: "Side 1" }, { hold: 20, say: "Hold, keep your back long", side: "Side 1" }, { to: 0, d: 2, say: "Come back up" }, { to: 2, d: 2, say: "Swap legs" }, { to: 3, d: 2, say: "Hinge forward from your hips", side: "Side 2" }, { hold: 20, say: "Hold, keep your back long", side: "Side 2" }, { to: 2, d: 2, say: "Come back up" }, { hold: 8, say: "Relax" }]) }
  },
  march: {
    name: "March on the spot", area: "Whole body", poses: [[0, 0], [1, 0], [1, 0]],
    how: "Lift your knees in turn and swing your arms.",
    long: { dose: "1 minute", plan: reps(17, [{ to: 1, d: 0.9, say: "Lift your knee" }, { to: 0, d: 0.9, say: "Swing your arms" }, { to: 2, d: 0.9, say: "Now the other knee" }, { to: 0, d: 0.9, say: "Swing your arms" }]) }
  },
  drawin: {
    name: "Belly-button draw-in", area: "Deep core", poses: [[0, 0], [1, 0]],
    how: "Gently draw your belly button toward your spine and keep breathing.",
    short: { dose: "3 \u00d7 8 s", plan: reps(3, [{ to: 1, d: 1, say: "Draw your belly button in" }, { hold: 8, say: "Hold it gently, keep breathing" }, { to: 0, d: 1, say: "Let go" }, { hold: 0.5, say: "Let go" }]) },
    long: { dose: "5 \u00d7 10 s", plan: reps(5, [{ to: 1, d: 1, say: "Draw your belly button in" }, { hold: 10, say: "Hold it gently, keep breathing" }, { to: 0, d: 1, say: "Let go" }]) }
  },
  exhale: {
    name: "Ribs-down exhale", area: "Deep core", poses: [[0, 0], [1, 0]],
    how: "Breathe out slowly through pursed lips until your lower ribs drop.",
    short: { dose: "4 slow breaths", plan: reps(4, [{ to: 1, d: 4, say: "Breathe out slowly, ribs down" }, { hold: 1, say: "Feel your belly firm" }, { to: 0, d: 3, say: "Breathe in through your nose" }]) }
  },
  squeeze: {
    name: "Glute squeeze", area: "Glutes", poses: [[0, 0], [1, 0]],
    how: "Squeeze your buttocks without leaning back; your tailbone tucks slightly.",
    short: { dose: "5 \u00d7 4 s", plan: reps(5, [{ to: 1, d: 0.6, say: "Squeeze your glutes" }, { hold: 4, say: "Hold, don't lean back" }, { to: 0, d: 0.6, say: "Release" }, { hold: 0.8, say: "Release" }]) },
    long: { dose: "10 \u00d7 4 s", plan: reps(10, [{ to: 1, d: 0.6, say: "Squeeze your glutes" }, { hold: 4, say: "Hold, don't lean back" }, { to: 0, d: 0.6, say: "Release" }, { hold: 0.8, say: "Release" }]) }
  },
  floorlift: {
    name: "Pelvic-floor lift", area: "Pelvic floor", poses: [[0, 0], [1, 0]],
    how: "Gently lift your pelvic floor as you draw in, then let go fully.",
    short: { dose: "4 \u00d7 5 s", plan: reps(4, [{ to: 1, d: 1, say: "Lift and draw in" }, { hold: 5, say: "Hold, keep breathing" }, { to: 0, d: 1, say: "Let go fully" }, { hold: 1, say: "Let go fully" }]) }
  },
  oneleg: {
    name: "Single-leg stand", area: "Core and hips", poses: [[0, 0], [1, 0], [1, 1]],
    how: "Draw in, lift one foot a little and keep your hips level.",
    short: { dose: "12 s each side", plan: reps(1, [{ to: 1, d: 1.5, say: "Draw in, lift one foot", side: "Side 1" }, { hold: 12, say: "Keep your hips level", side: "Side 1" }, { to: 0, d: 1, say: "Foot down" }, { to: 2, d: 1.5, say: "Now the other foot", side: "Side 2" }, { hold: 12, say: "Keep your hips level", side: "Side 2" }, { to: 0, d: 1, say: "Foot down" }]) }
  },
  kneelift: {
    name: "Slow knee lift", area: "Deep core", poses: [[0, 0], [1, 0], [1, 0]],
    how: "Draw in, lift one knee slowly and keep your pelvis and back still.",
    short: { dose: "3 each side", plan: reps(3, KNEE_LIFT) },
    long: { dose: "6 each side", plan: reps(6, KNEE_LIFT) }
  },
  wallback: {
    name: "Wall flat-back", area: "Deep core", poses: [[0, 0], [1, 0]],
    how: "Back to a wall, heels a little forward: press your lower back flat against it.",
    short: { dose: "4 \u00d7 5 s", plan: reps(4, WALL_BACK) },
    long: { dose: "8 \u00d7 5 s", plan: reps(8, WALL_BACK) }
  },
  wallbug: {
    name: "Wall dead bug", area: "Deep core", poses: [[0, 0], [1, 0], [1, 0]],
    how: "Lower back flat on the wall, arms forward, lift one knee at a time.",
    long: { dose: "6 each side", plan: reps(6, [{ to: 1, d: 1.5, say: "Back flat, lift one knee" }, { hold: 1.5, say: "Keep your back on the wall" }, { to: 0, d: 1.5, say: "Lower slowly" }, { to: 2, d: 1.5, say: "Now the other knee" }, { hold: 1.5, say: "Keep your back on the wall" }, { to: 0, d: 1.5, say: "Lower slowly" }]) }
  },
  wallsit: {
    name: "Shallow wall sit", area: "Core and thighs", poses: [[0, 0], [1, 0]],
    how: "Lower back flat on the wall, slide a little way down and hold.",
    long: { dose: "3 \u00d7 15 s", plan: reps(3, [{ to: 1, d: 2, say: "Slide a little way down" }, { hold: 15, say: "Hold, back flat on the wall" }, { to: 0, d: 2, say: "Slide back up" }, { hold: 1, say: "Slide back up" }]) }
  },
  squat: {
    name: "Braced mini squat", area: "Glutes", poses: [[0, 0], [1, 0]],
    how: "Draw in, sit back a quarter of the way, stand by squeezing your glutes.",
    long: { dose: "12 slow", plan: reps(12, [{ to: 1, d: 2, say: "Draw in, sit back a little" }, { to: 0, d: 2, say: "Squeeze your glutes to stand" }, { hold: 1, say: "Stand tall" }]) }
  },
  wallplank: {
    name: "Wall plank", area: "Deep core", poses: [[0, 0], [1, 0]],
    how: "Hands on a wall at chest height, step back, body straight, belly drawn in.",
    long: { dose: "3 \u00d7 15 s", plan: reps(3, [{ to: 1, d: 2, say: "Draw in, body straight" }, { hold: 15, say: "Hold, no sagging" }, { to: 0, d: 2, say: "Ease off" }, { hold: 1, say: "Ease off" }]) }
  },
  suitcase: {
    name: "Suitcase hold", area: "Side core", poses: [[0, 0], [1, 0], [0, 1], [1, 1]],
    how: "Hold a bag in one hand and stand tall without leaning.",
    long: { dose: "25 s each side", plan: reps(1, [{ to: 1, d: 2, say: "Stand tall, don't lean", side: "Side 1" }, { hold: 25, say: "Hold, shoulders level", side: "Side 1" }, { to: 0, d: 1, say: "Put it down" }, { to: 2, d: 2, say: "Swap hands" }, { to: 3, d: 1, say: "Stand tall, don't lean", side: "Side 2" }, { hold: 25, say: "Hold, shoulders level", side: "Side 2" }, { to: 2, d: 1, say: "Put it down" }, { hold: 3, say: "Relax" }]) }
  }
}
var SHORT_STRETCHES = ["tilt", "drawin", "heel", "squeeze", "side", "exhale", "rolls", "oneleg", "chin", "kneelift", "floorlift", "wallback"]
var LONG_ROUTINES = [["tilt", "hip", "chin"], ["wallback", "wallbug", "squat"], ["march", "ham", "rolls"], ["drawin", "wallplank", "wallsit"], ["kneelift", "suitcase", "squeeze"]]
// The moves that build the deep front core, for `stretches: core`.
var CORE_STRETCHES = ["tilt", "drawin", "exhale", "squeeze", "floorlift", "oneleg", "kneelift", "wallback", "wallbug", "wallsit", "squat", "wallplank", "suitcase"]

function stepLength(s) { return s.d !== undefined ? s.d : s.hold }

function ease(f) { return f < 0.5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2 }

// Where the figure is at `t` seconds into a stretch: the instruction for that moment, the rep and hold
// counters, and which rendered frame to show. Past the demonstration it rests on the hold's frame.
function stretchAt(key, kind, t) {
  var stretch = STRETCHES[key]
  var plan = stretch[kind].plan
  var cycle = plan.seq.reduce(function (n, s) { return n + stepLength(s) }, 0)
  var time = Math.max(0, t) % (cycle * plan.reps)
  var rep = Math.floor(time / cycle) + 1
  var u = time - (rep - 1) * cycle
  var from = 0, to = 0, k = 1, step = plan.seq[plan.seq.length - 1]
  for (var i = 0; i < plan.seq.length; i++) {
    var s = plan.seq[i], len = stepLength(s)
    if (u < len) {
      step = s
      if (s.to !== undefined) { to = s.to; k = ease(u / len) } else { to = from; k = 1 }
      break
    }
    u -= len
    if (s.to !== undefined) from = s.to
  }
  var demo = t < DEMO_SECONDS
  var hasHold = plan.seq.some(function (s) { return s.hold !== undefined && s.hold >= 3 })
  var figure = demo ? figureFrame(stretch, from, to, k) : restFrame(stretch, plan, to)
  return {
    say: demo ? step.say : hasHold ? "Look out the window while you hold it" : "Keep going, eyes on something far away",
    rep: rep,
    reps: plan.reps,
    side: step.side || "",
    hold_left: step.hold !== undefined ? Math.ceil(step.hold - u) : 0,
    frame: figure.frame,
    mirror: figure.mirror,
    demo: demo
  }
}

function figureFrame(stretch, from, to, k) {
  if (stretch.cycle) return { frame: Math.round(((from + k) % 4) / 4 * FIGURE_CYCLE) % FIGURE_CYCLE, mirror: false }
  var a = stretch.poses[from], b = stretch.poses[to]
  var f = Math.min(1, Math.max(0, a[0] + (b[0] - a[0]) * k))
  // The frames were rendered at eased positions, (1 - cos(pi i / 11)) / 2; this inverts that.
  return { frame: Math.round(Math.acos(1 - 2 * f) / Math.PI * (FIGURE_FRAMES - 1)), mirror: (k < 0.5 ? a : b)[1] === 1 }
}

// The still that stays on screen after the demonstration: the hold, facing the side being worked.
function restFrame(stretch, plan, to) {
  if (stretch.cycle) return { frame: FIGURE_CYCLE / 4, mirror: false }
  var hold = figureFrame(stretch, 0, plan.seq[0].to, 1)
  return { frame: hold.frame, mirror: stretch.poses[to][1] === 1 }
}

// The rotations for this configuration. With every move on, long breaks take the routines above in
// turn. With a chosen list, they walk through the chosen long-break moves three at a time, in the
// routines' order, wrapping round, so every move gets its turn.
function rotations(setting) {
  if (setting === true) {
    return { short: SHORT_STRETCHES.map(function (key) { return [key] }), long: LONG_ROUTINES }
  }
  var chosen = Array.isArray(setting) ? setting : []
  var on = function (key) { return chosen.indexOf(key) >= 0 }
  var order = []
  LONG_ROUTINES.forEach(function (routine) {
    routine.forEach(function (key) { if (on(key) && order.indexOf(key) < 0) order.push(key) })
  })
  var long = []
  if (order.length > 0 && order.length <= 3) long.push(order)
  for (var start = 0; order.length > 3 && (start === 0 || start % order.length !== 0); start += 3) {
    long.push([0, 1, 2].map(function (i) { return order[(start + i) % order.length] }))
  }
  return { short: SHORT_STRETCHES.filter(on).map(function (key) { return [key] }), long: long }
}

// The stretch for the current break, `elapsed` ms in, or null when none is enabled for it.
// A long break walks through its routine's moves in equal parts.
function breakStretch(timer, elapsed) {
  var kind = timer.phase === "long_break" ? "long" : "short"
  var rotation = rotations(timer.config.stretches)[kind]
  if (rotation.length === 0) return null
  var keys = rotation[timer.stretch % rotation.length]
  var part = timer.total / keys.length
  elapsed = Math.max(0, elapsed)
  var step = Math.min(keys.length - 1, Math.floor(elapsed / part))
  var key = keys[step], stretch = STRETCHES[key]
  return {
    kind: kind,
    key: key,
    name: stretch.name,
    how: stretch.how,
    area: stretch.area,
    dose: stretch[kind].dose,
    step: step,
    step_elapsed_ms: Math.max(0, elapsed - step * part),
    steps: keys.map(function (k) { return { name: STRETCHES[k].name, dose: STRETCHES[k][kind].dose } })
  }
}

if (typeof module !== "undefined") {
  module.exports = {
    SECOND: SECOND,
    MINUTE: MINUTE,
    defaultConfig: defaultConfig,
    parseDuration: parseDuration,
    parseConfig: parseConfig,
    advanceClock: advanceClock,
    createTimer: createTimer,
    tick: tick,
    startBreak: startBreak,
    setEnabled: setEnabled,
    stop: stop,
    start: start,
    status: status,
    snooze: snooze,
    skip: skip,
    reload: reload,
    act: act,
    snapshot: snapshot,
    restore: restore,
    STRETCHES: STRETCHES,
    SHORT_STRETCHES: SHORT_STRETCHES,
    LONG_ROUTINES: LONG_ROUTINES,
    STRETCH_NAMES: STRETCH_NAMES,
    CORE_STRETCHES: CORE_STRETCHES,
    rotations: rotations,
    FIGURE_FRAMES: FIGURE_FRAMES,
    FIGURE_CYCLE: FIGURE_CYCLE,
    DEMO_SECONDS: DEMO_SECONDS,
    stretchAt: stretchAt,
    breakStretch: breakStretch
  }
}
