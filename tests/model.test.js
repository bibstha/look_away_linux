const test = require("node:test")
const assert = require("node:assert/strict")

const Model = require("../Model.js")

const s = (seconds) => seconds * 1000

function config(overrides = {}) {
  return { ...Model.defaultConfig(), ...overrides }
}

function fast() {
  return config({ work_duration: s(10), short_break: s(2), long_break: s(5), long_break_every: 4 })
}

test("snooze adds time and preserves a deferred break", () => {
  const t = Model.createTimer(config(), 0)
  assert.equal(Model.snooze(t, 5, 0), true)
  assert.equal(Model.status(t, 0).remaining_seconds, 2100)
  assert.equal(Model.snooze(t, 1, 0), true)
  assert.equal(Model.status(t, 0).remaining_seconds, 2160)
  assert.equal(Model.snooze(t, 2, 0), false)
  Model.startBreak(t, "long_break", 0)
  assert.equal(Model.snooze(t, 5, 0), false)
  const later = s(5)
  assert.equal(Model.snooze(t, 5, later), true)
  assert.equal(Model.status(t, later).remaining_seconds, 300)
  assert.equal(Model.status(t, later).phase, "work")
  assert.equal(Model.status(t, later).next_break, "long_break")
  Model.tick(t, later + s(300))
  assert.equal(Model.status(t, later + s(300)).phase, "long_break")
  assert.equal(Model.status(t, later + s(300)).skip_wait_seconds, 5)
  Model.setEnabled(t, false, later)
  assert.equal(Model.snooze(t, 15, later), true)
  assert.equal(Model.status(t, later).remaining_seconds, 2700)
})

test("skip is locked for five seconds", () => {
  const t = Model.createTimer(config(), 0)
  assert.equal(Model.skip(t, 0), false)
  Model.startBreak(t, "short_break", 0)
  assert.equal(Model.status(t, 0).skip_wait_seconds, 5)
  assert.equal(Model.skip(t, 4999), false)
  assert.equal(Model.skip(t, s(5)), true)
  assert.equal(Model.status(t, 0).phase, "work")
  assert.equal(Model.status(t, 0).completed_short_breaks, 0)
})

test("the warning disappears without moving the deadline", () => {
  const t = Model.createTimer(config(), 0)
  for (const [elapsed, expected] of [[1739, false], [1740, true], [1747, true], [1748, false], [1799, false]]) {
    assert.equal(Model.status(t, s(elapsed)).warning, expected, `at ${elapsed}s`)
  }
})

test("the bar shows minutes, then seconds in the final minute", () => {
  const t = Model.createTimer(config(), 0)
  for (const [elapsed, label] of [[0, "30"], [60, "29"], [1739, "2"], [1740, "60"], [1741, "59"]]) {
    assert.equal(Model.status(t, s(elapsed)).label, label, `at ${elapsed}s`)
  }
})

test("every fourth completed break is long, and work restarts after each", () => {
  let now = 0
  const t = Model.createTimer(fast(), now)
  for (const expected of ["short_break", "short_break", "short_break", "long_break", "short_break"]) {
    now += s(10)
    Model.tick(t, now)
    assert.equal(Model.status(t, now).phase, expected)
    now += expected === "long_break" ? s(5) : s(2)
    Model.tick(t, now)
    assert.equal(Model.status(t, now).phase, "work")
    assert.equal(Model.status(t, now).remaining_seconds, 10)
  }
})

test("disabling freezes work, and disabling during a break dismisses it", () => {
  const t = Model.createTimer(fast(), 0)
  Model.setEnabled(t, false, s(3))
  Model.tick(t, s(100))
  assert.equal(Model.status(t, 0).remaining_seconds, 7)
  assert.equal(Model.status(t, 0).label, "Paused")
  Model.setEnabled(t, true, s(100))
  assert.equal(Model.status(t, s(100)).remaining_seconds, 7)
  Model.startBreak(t, "long_break", 0)
  Model.setEnabled(t, false, 0)
  assert.equal(Model.status(t, 0).phase, "work")
  assert.equal(Model.status(t, 0).completed_short_breaks, 0)
})

test("skipped breaks do not count, and a late tick does not skip the overlay", () => {
  const t = Model.createTimer(fast(), 0)
  Model.tick(t, s(1000))
  assert.equal(Model.status(t, s(1000)).phase, "short_break")
  assert.equal(Model.status(t, s(1000)).remaining_seconds, 2)
  assert.equal(Model.skip(t, 0), false)
  assert.equal(Model.status(t, 0).completed_short_breaks, 0)
  t.config.long_break_every = 0
  for (let i = 0; i < 5; i++) {
    Model.startBreak(t, "short_break", 0)
    Model.tick(t, s(2))
  }
  assert.equal(Model.status(t, 0).next_break, "short_break")
  Model.reload(t, fast(), 0)
  assert.equal(Model.status(t, 0).completed_short_breaks, 0)
})

test("the clock does not count sleep or a clock moved backwards", () => {
  assert.equal(Model.advanceClock(100, s(1), s(1) + 200), 300)
  assert.equal(Model.advanceClock(100, s(1), s(1) + s(5)), 100 + s(5))
  assert.equal(Model.advanceClock(100, s(1), s(1) + s(3600)), 100, "a night of sleep")
  assert.equal(Model.advanceClock(100, s(10), s(1)), 100, "clock set back")
})

test("a night of sleep does not start a break on wake", () => {
  const t = Model.createTimer(config(), 0)
  const wake = Model.advanceClock(s(600), s(600), s(600) + s(8 * 3600))
  Model.tick(t, wake)
  assert.equal(Model.status(t, wake).phase, "work")
  assert.equal(Model.status(t, wake).remaining_seconds, 1200)
})

test("commands report their errors", () => {
  const t = Model.createTimer(config(), 0)
  assert.match(Model.act(t, "skip", 0), /five seconds/)
  assert.match(Model.act(t, "snooze 2", 0), /1, 5 or 15/)
  assert.match(Model.act(t, "snooze", 0), /1, 5 or 15/)
  assert.equal(Model.act(t, "nonsense", 0), "Unknown command")
  assert.equal(Model.act(t, "snooze 5", 0), "")
  assert.equal(Model.act(t, "toggle", 0), "")
  assert.equal(Model.status(t, 0).enabled, false)
  assert.equal(Model.act(t, "resume", 0), "")
  assert.equal(Model.act(t, "pause", 0), "")
  assert.equal(Model.act(t, "short-break", 0), "")
  assert.equal(Model.status(t, 0).phase, "short_break")
  assert.equal(Model.status(t, 0).enabled, true)
  assert.equal(Model.act(t, "long-break", 0), "")
  assert.equal(Model.status(t, 0).phase, "long_break")
  assert.equal(Model.act(t, "skip", s(5)), "")
})

test("stop turns everything off until start begins a fresh session", () => {
  const t = Model.createTimer(fast(), 0)
  Model.tick(t, s(10))
  assert.equal(Model.status(t, s(10)).phase, "short_break")
  assert.equal(Model.act(t, "stop", s(10)), "", "stops even during a break")
  let state = Model.status(t, s(10))
  assert.equal(state.stopped, true)
  assert.equal(state.enabled, false)
  assert.equal(state.phase, "work")
  assert.equal(state.label, "Off")
  assert.equal(state.warning, false)

  Model.tick(t, s(100000))
  assert.equal(Model.status(t, s(100000)).phase, "work", "no break while stopped")

  for (const command of ["short-break", "long-break", "resume", "pause", "toggle", "snooze 5", "skip"]) {
    assert.match(Model.act(t, command, s(100)), /stopped/, command)
    assert.equal(Model.status(t, s(100)).stopped, true, command)
  }

  assert.equal(Model.act(t, "start", s(200)), "")
  state = Model.status(t, s(200))
  assert.equal(state.stopped, false)
  assert.equal(state.enabled, true)
  assert.equal(state.remaining_seconds, 10)
  assert.equal(state.completed_short_breaks, 0)
  Model.tick(t, s(210))
  assert.equal(Model.status(t, s(210)).phase, "short_break")
})

test("stop clears completed breaks and is not pause", () => {
  const t = Model.createTimer(fast(), 0)
  t.completed = 2
  Model.setEnabled(t, false, s(3))
  assert.equal(Model.status(t, s(3)).stopped, false)
  assert.equal(Model.status(t, s(3)).remaining_seconds, 7)
  Model.stop(t, s(3))
  assert.equal(Model.status(t, s(3)).completed_short_breaks, 0)
  Model.start(t, s(3))
  assert.equal(Model.status(t, s(3)).remaining_seconds, 10)
})

test("a saved timer resumes where it stopped", () => {
  const t = Model.createTimer(config(), 0)
  const saved = JSON.stringify(Model.snapshot(t, s(600), 5000000))
  const restored = Model.restore(saved, config(), 42, 5000000 + s(3))
  assert.equal(Model.status(restored, 42).remaining_seconds, 1200)
  assert.equal(Model.status(restored, 42).phase, "work")
})

test("a saved break keeps its skip delay, paused state and deferred break", () => {
  const t = Model.createTimer(config(), 0)
  Model.startBreak(t, "short_break", 0)
  let restored = Model.restore(JSON.stringify(Model.snapshot(t, s(2), 1000)), config(), 0, 1000)
  assert.equal(Model.status(restored, 0).phase, "short_break")
  assert.equal(Model.status(restored, 0).skip_wait_seconds, 3)
  assert.equal(Model.status(restored, 0).remaining_seconds, 28)

  const paused = Model.createTimer(config(), 0)
  Model.setEnabled(paused, false, s(100))
  restored = Model.restore(JSON.stringify(Model.snapshot(paused, s(200), 1000)), config(), 7, 1000)
  assert.equal(Model.status(restored, 7).enabled, false)
  assert.equal(Model.status(restored, 7).remaining_seconds, 1700)

  const deferred = Model.createTimer(config(), 0)
  Model.startBreak(deferred, "long_break", 0)
  Model.snooze(deferred, 5, s(5))
  restored = Model.restore(JSON.stringify(Model.snapshot(deferred, s(5), 1000)), config(), 0, 1000)
  assert.equal(Model.status(restored, 0).next_break, "long_break")
})

test("old or damaged saved state starts fresh", () => {
  const t = Model.createTimer(config(), 0)
  const good = Model.snapshot(t, 0, 1000000)
  const text = JSON.stringify(good)
  assert.equal(Model.restore(text, config(), 0, 1000000 + s(121)), null, "too old")
  assert.equal(Model.restore(text, config(), 0, 1), null, "from the future")
  assert.notEqual(Model.restore(text, config(), 0, 1000000 + s(120)), null)
  for (const damaged of [
    "", "not json", "null", "3",
    JSON.stringify({ ...good, phase: "nap" }),
    JSON.stringify({ ...good, enabled: "yes" }),
    JSON.stringify({ ...good, remaining: -1 }),
    JSON.stringify({ ...good, remaining: "1" }),
    JSON.stringify({ ...good, paused: null }),
    JSON.stringify({ ...good, completed: null }),
    JSON.stringify({ ...good, total: null }),
    JSON.stringify({ ...good, saved_at: null }),
    JSON.stringify({ ...good, pending_break: "work" })
  ]) {
    assert.equal(Model.restore(damaged, config(), 0, 1000000), null, damaged)
  }
})

test("durations accept units and reject bare numbers", () => {
  assert.equal(Model.parseDuration("30s"), s(30))
  assert.equal(Model.parseDuration("20m"), s(1200))
  assert.equal(Model.parseDuration("1h 30m"), s(5400))
  assert.equal(Model.parseDuration("2 hours"), s(7200))
  for (const bad of ["30", "-1s", "", "m", "5 parsecs", "toString", "1.5h"]) {
    assert.equal(Model.parseDuration(bad), null, bad)
  }
})

test("the configuration inherits defaults and rejects anything invalid", () => {
  assert.equal(Model.parseConfig("").config.work_duration, s(1800))
  assert.equal(Model.parseConfig(null).config.work_duration, s(1800))
  const { config: c } = Model.parseConfig("---\n# comment\nwork_duration: 20m  # short\nlong_break_every: 0\nshort_break: \"45s\"\r\n")
  assert.equal(c.work_duration, s(1200))
  assert.equal(c.short_break, s(45))
  assert.equal(c.long_break, s(180))
  assert.equal(c.long_break_every, 0)
  for (const invalid of [
    "short_break: 0s",
    "long_break: -1s",
    "work_duration: 8days",
    "work_duraton: 20m",
    "short_break: 30",
    "short_break:",
    "long_break_every: 1.5",
    "long_break_every: 4m",
    "warning_before: 8days",
    "warning_duration: 61s",
    "work_duration: 20m\nwork_duration: 30m",
    "constructor: 1s",
    "- work_duration: 20m"
  ]) {
    assert.ok(Model.parseConfig(invalid).error, invalid)
  }
})

test("the example configuration is valid", () => {
  const fs = require("node:fs")
  const path = require("node:path")
  const text = fs.readFileSync(path.join(__dirname, "../config.example.yaml"), "utf8")
  assert.deepEqual(Model.parseConfig(text), { config: Model.defaultConfig() })
})

function posture(overrides = {}) {
  return config({ work_duration: s(1800), posture_every: s(600), posture_duration: s(5), ...overrides })
}

// Ticks every second, as the service does, and returns when the nudge showed.
function postureTimes(t, from, to) {
  const shown = []
  for (let now = from; now <= to; now += s(1)) {
    Model.tick(t, now)
    if (Model.status(t, now).posture) shown.push(now / 1000)
  }
  return shown
}

test("the posture nudge shows every posture_every of work, for posture_duration", () => {
  const t = Model.createTimer(posture(), 0)
  assert.deepEqual(postureTimes(t, 0, s(1300)), [600, 601, 602, 603, 604, 1200, 1201, 1202, 1203, 1204])
})

test("a late tick skips missed posture nudges rather than showing them all", () => {
  const t = Model.createTimer(posture(), 0)
  Model.tick(t, s(1210))
  assert.equal(Model.status(t, s(1210)).posture, false)
  assert.deepEqual(postureTimes(t, s(1211), s(1805)), [])
  const u = Model.createTimer(posture({ work_duration: s(5000) }), 0)
  Model.tick(u, s(1203))
  assert.equal(Model.status(u, s(1203)).posture, true, "still inside the window")
  assert.deepEqual(postureTimes(u, s(1204), s(1900)), [1204, 1800, 1801, 1802, 1803, 1804])
})

test("the posture nudge counts work time only", () => {
  const t = Model.createTimer(posture({ work_duration: s(900), short_break: s(30) }), 0)
  postureTimes(t, 0, s(930))
  assert.equal(Model.status(t, s(930)).phase, "work", "the break ended")
  assert.deepEqual(postureTimes(t, s(931), s(1540)), [1530, 1531, 1532, 1533, 1534], "ten minutes after the break")

  const paused = Model.createTimer(posture(), 0)
  Model.setEnabled(paused, false, s(500))
  assert.deepEqual(postureTimes(paused, s(500), s(2000)), [], "not while paused")
  Model.setEnabled(paused, true, s(2000))
  assert.deepEqual(postureTimes(paused, s(2000), s(2600)), [2600], "ten minutes after resuming")

  const breaking = Model.createTimer(posture(), 0)
  Model.startBreak(breaking, "long_break", s(598))
  assert.equal(Model.status(breaking, s(600)).posture, false, "not during a break")
  Model.snooze(breaking, 5, s(603))
  assert.equal(Model.status(breaking, s(603)).posture, false, "a postponed break restarts the interval")
})

test("the posture nudge gives way to the break heads-up and countdown", () => {
  const warned = Model.createTimer(posture({ work_duration: s(660) }), 0)
  assert.equal(Model.status(warned, s(602)).warning, true)
  assert.equal(Model.status(warned, s(602)).posture, false)
  const counting = Model.createTimer(posture({ work_duration: s(603), warning_before: s(0) }), 0)
  assert.equal(Model.status(counting, s(597)).posture, false)
  assert.equal(Model.status(counting, s(598)).posture, false, "inside the final five seconds")
  const plain = Model.createTimer(posture({ work_duration: s(700), warning_before: s(0) }), 0)
  assert.equal(Model.status(plain, s(600)).posture, true)
})

test("posture_every 0s turns the nudge off", () => {
  const t = Model.createTimer(posture({ posture_every: 0 }), 0)
  assert.deepEqual(postureTimes(t, 0, s(1700)), [])
})

test("the posture interval survives a shell restart", () => {
  const t = Model.createTimer(posture(), 0)
  const saved = Model.snapshot(t, s(400), 1000)
  let restored = Model.restore(JSON.stringify(saved), posture(), 0, 1000)
  assert.deepEqual(postureTimes(restored, 0, s(205)), [200, 201, 202, 203, 204])
  restored = Model.restore(JSON.stringify(saved), posture({ posture_every: s(60) }), 0, 1000)
  assert.deepEqual(postureTimes(restored, 0, s(61)), [60, 61], "a shorter interval applies at once")
  const old = { ...saved }
  delete old.posture_in
  restored = Model.restore(JSON.stringify(old), posture(), 0, 1000)
  assert.deepEqual(postureTimes(restored, 0, s(600)), [600], "state saved before nudges existed")
})

test("posture settings are validated", () => {
  const { config: c } = Model.parseConfig("posture_every: 20m\nposture_duration: 3s\n")
  assert.equal(c.posture_every, s(1200))
  assert.equal(c.posture_duration, s(3))
  assert.equal(Model.parseConfig("posture_every: 0s").config.posture_every, 0)
  for (const invalid of ["posture_every: 8days", "posture_duration: 61s", "posture_every: 5s\nposture_duration: 5s", "posture_every: 10"]) {
    assert.ok(Model.parseConfig(invalid).error, invalid)
  }
})

test("every stretch has its plans, figure frames and a one-line instruction", () => {
  const fs = require("node:fs")
  const path = require("node:path")
  const frames = new Set(fs.readdirSync(path.join(__dirname, "../stretches")))
  const used = new Set()
  for (const key of Model.SHORT_STRETCHES) assert.ok(Model.STRETCHES[key].short, key)
  for (const routine of Model.LONG_ROUTINES) {
    assert.equal(routine.length, 3)
    for (const key of routine) assert.ok(Model.STRETCHES[key].long, key)
  }
  for (const [key, s] of Object.entries(Model.STRETCHES)) {
    assert.ok(s.how.length <= 80, `${key} instruction is ${s.how.length} characters`)
    // A short plan fits a 30-second break; a long one, a third of a three-minute break.
    const length = (kind) => s[kind].plan.reps * s[kind].plan.seq.reduce((n, step) => n + (step.d ?? step.hold), 0)
    if (s.short) assert.ok(length("short") <= 33, `${key} short plan is ${length("short")} s`)
    if (s.long) assert.ok(length("long") >= 50 && length("long") <= 62, `${key} long plan is ${length("long")} s`)
    const count = s.cycle ? Model.FIGURE_CYCLE : Model.FIGURE_FRAMES
    for (let i = 0; i < count; i++) {
      const name = `${key}_${String(i).padStart(2, "0")}.webp`
      assert.ok(frames.has(name), name)
      used.add(name)
    }
    for (const kind of ["short", "long"]) {
      if (!s[kind]) continue
      // Every frame a plan asks for exists, for the whole of one pass through it.
      for (let t = 0; t < 120; t += 0.05) {
        const at = Model.stretchAt(key, kind, t)
        assert.ok(at.frame >= 0 && at.frame < count, `${key} ${kind} frame ${at.frame} at ${t}`)
      }
    }
  }
  assert.deepEqual([...frames].filter((f) => !used.has(f)), [], "no stray frames")
})

test("a stretch demonstrates for seven seconds, then rests on the hold", () => {
  let at = Model.stretchAt("tilt", "short", 0)
  assert.deepEqual([at.say, at.frame, at.rep, at.demo], ["Draw in, tuck your tailbone under", 0, 1, true])
  at = Model.stretchAt("tilt", "short", 1.5)
  assert.deepEqual([at.say, at.frame, at.hold_left], ["Hold, breathe", 11, 3])
  at = Model.stretchAt("tilt", "short", 0.5)
  assert.ok(at.frame > 0 && at.frame < 11, "eases between start and hold")
  at = Model.stretchAt("tilt", "short", 6)
  assert.equal(at.rep, 2)
  at = Model.stretchAt("tilt", "short", 7)
  assert.deepEqual([at.demo, at.frame, at.say], [false, 11, "Look out the window while you hold it"])
  at = Model.stretchAt("march", "long", 20)
  assert.equal(at.say, "Keep going, eyes on something far away")
  assert.equal(Model.stretchAt("tilt", "short", 1e6).demo, false)
})

test("the second side of a stretch is the mirrored figure", () => {
  assert.equal(Model.stretchAt("side", "short", 2).mirror, false)
  let at = Model.stretchAt("side", "short", 15)
  assert.deepEqual([at.side, at.mirror], ["Side 2", true])
  at = Model.stretchAt("hip", "long", 5)
  assert.deepEqual([at.side, at.mirror, at.demo], ["Side 1", false, true])
  at = Model.stretchAt("hip", "long", 35)
  assert.deepEqual([at.side, at.mirror], ["Side 2", true])
  // Marching shows one knee only; the other side isn't flipped.
  for (let t = 0; t < 7; t += 0.1) assert.equal(Model.stretchAt("march", "long", t).mirror, false)
})

test("shoulder rolls go round a circle of frames", () => {
  const frames = new Set()
  for (let t = 0; t < 2.8; t += 0.05) frames.add(Model.stretchAt("rolls", "short", t).frame)
  assert.ok(frames.size >= 12, `${frames.size} distinct frames`)
  assert.equal(Model.stretchAt("rolls", "short", 30).frame, Model.FIGURE_CYCLE / 4)
})

test("breaks rotate through stretches, and long breaks walk through three", () => {
  const t = Model.createTimer(config(), 0)
  assert.equal(Model.status(t, 0).stretch, null, "nothing during work")
  const shown = []
  for (let i = 0; i <= Model.SHORT_STRETCHES.length; i++) {
    Model.startBreak(t, "short_break", 0)
    shown.push(Model.status(t, 0).stretch.key)
  }
  assert.deepEqual(shown, [...Model.SHORT_STRETCHES, "tilt"])
  Model.startBreak(t, "long_break", 0)
  const steps = [0, 59, 60, 121, 179].map((s) => Model.status(t, s * 1000).stretch)
  assert.deepEqual(steps.map((s) => s.key), ["tilt", "tilt", "hip", "chin", "chin"])
  assert.deepEqual(steps.map((s) => s.step), [0, 0, 1, 2, 2])
  assert.equal(steps[1].step_elapsed_ms, 59000)
  assert.equal(steps[2].step_elapsed_ms, 0)
  assert.deepEqual(steps[0].steps.map((s) => s.name), ["Standing pelvic tilt", "Hip-flexor stretch", "Chin tucks"])
  assert.equal(steps[0].kind, "long")
  Model.startBreak(t, "long_break", 0)
  assert.equal(Model.status(t, 0).stretch.key, "wallback", "the next long break takes the next routine")
})

test("stretches can be chosen by name", () => {
  assert.deepEqual(Model.parseConfig("stretches: chin_tucks, hip_flexor, chin_tucks").config.stretches, ["chin", "hip"])
  assert.deepEqual(Model.parseConfig("stretches: [heel_raises, march]").config.stretches, ["heel", "march"])
  assert.deepEqual(Object.values(Model.STRETCH_NAMES).sort(), Object.keys(Model.STRETCHES).sort())
  assert.match(Model.parseConfig("stretches: chin_tucks, toe_touch").error, /^Unknown stretch: toe_touch\./)
  assert.ok(Model.parseConfig("stretches: chin_tucks,").error, "a trailing comma names nothing")

  assert.deepEqual(Model.parseConfig("stretches: core, hip_flexor, pelvic_tilt").config.stretches, [...Model.CORE_STRETCHES, "hip"])
  assert.ok(Model.CORE_STRETCHES.every((key) => Model.STRETCHES[key]), "core names real moves")

  const t = Model.createTimer(config({ stretches: ["chin", "heel", "march", "ham"] }), 0)
  const shown = []
  for (let i = 0; i < 3; i++) {
    Model.startBreak(t, "short_break", 0)
    shown.push(Model.status(t, 0).stretch.key)
  }
  assert.deepEqual(shown, ["heel", "chin", "heel"], "short breaks keep the catalogue order")
  Model.startBreak(t, "long_break", 0)
  const first = Model.status(t, 0).stretch
  assert.deepEqual(first.steps.map((s) => s.name), ["Chin tucks", "March on the spot", "Hamstring stretch"], "the chosen long moves, in routine order")

  const two = Model.createTimer(config({ stretches: ["ham", "chin"] }), 0)
  Model.startBreak(two, "long_break", 0)
  const halves = [0, 89, 90].map((s) => Model.status(two, s * 1000).stretch)
  assert.deepEqual(halves.map((s) => s.key), ["chin", "chin", "ham"], "two moves split the break in halves")

  // Four or more chosen: three at a time, wrapping round, so each takes its turn first.
  const long = Model.rotations(["tilt", "chin", "hip", "march"]).long
  assert.deepEqual(long, [["tilt", "hip", "chin"], ["march", "tilt", "hip"], ["chin", "march", "tilt"], ["hip", "chin", "march"]])
  assert.equal(Model.rotations(Model.CORE_STRETCHES).long.length, 10)

  const shortOnly = Model.createTimer(config({ stretches: ["heel"] }), 0)
  Model.startBreak(shortOnly, "long_break", 0)
  assert.equal(Model.status(shortOnly, 0).stretch, null, "no long-break move chosen, so a plain long break")
  Model.startBreak(shortOnly, "short_break", 0)
  assert.equal(Model.status(shortOnly, 0).stretch.key, "heel")
})

test("stretches can be turned off, and the rotation survives a restart", () => {
  const off = Model.createTimer(config({ stretches: false }), 0)
  Model.startBreak(off, "short_break", 0)
  assert.equal(Model.status(off, 0).stretch, null)
  assert.equal(Model.parseConfig("stretches: false").config.stretches, false)
  assert.equal(Model.parseConfig("stretches: yes").config.stretches, true)
  assert.ok(Model.parseConfig("stretches: maybe").error)

  const t = Model.createTimer(config(), 0)
  Model.startBreak(t, "short_break", 0)
  Model.startBreak(t, "short_break", 0)
  const saved = JSON.stringify(Model.snapshot(t, 0, 1000))
  const restored = Model.restore(saved, config(), 0, 1000)
  assert.equal(Model.status(restored, 0).stretch.key, Model.SHORT_STRETCHES[1])
  Model.startBreak(restored, "short_break", 0)
  assert.equal(Model.status(restored, 0).stretch.key, Model.SHORT_STRETCHES[2])
  const old = JSON.parse(saved)
  delete old.shown
  delete old.stretch
  const fresh = Model.restore(JSON.stringify(old), config(), 0, 1000)
  Model.startBreak(fresh, "short_break", 0)
  assert.equal(Model.status(fresh, 0).stretch.key, "tilt", "state saved before stretches existed starts over")
})
