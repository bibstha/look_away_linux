> [!IMPORTANT]
> **VIBECODED USING OPENAI CODEX**
>
> This project was built by prompting Codex to write and iterate on the code. It is an experimental personal project.

# Look Away for Omarchy

A small Omarchy plugin that reminds you to give your eyes a rest. Built for **Hyprland and the current Quickshell-based Omarchy bar**. The bar menu uses Omarchy’s native panel components and follows its theme, fonts, borders, and spacing. The break screen’s soft gradients and typography take visual inspiration from [LookAway](https://lookaway.com/); this is an independent Linux implementation.

## Screenshots

### Short break

The full-screen overlay with its countdown and break controls. Beside it, a stretch to do while you look away: the figure demonstrates it for a few seconds, then dims.

![Short break screen: the countdown on the left and a heel-raise stretch card on the right, with the figure's hands on a wall](docs/screenshots/break-screen.png)

### Long break

Three one-minute stretches, with the instruction for the moment, a hold countdown and the steps ahead.

![Long break screen: the countdown on the left and the second of three stretches, a hip-flexor stretch at a desk, on the right](docs/screenshots/long-break.png)

### The stretches

![The eight stretches at their hold: pelvic tilt, heel raises, side bends, shoulder rolls, chin tucks, hip-flexor stretch, hamstring stretch and marching on the spot](docs/screenshots/stretches.png)

### Omarchy bar menu

The actual menu using Omarchy’s native components and current theme.

<img src="docs/screenshots/menu.png" alt="Omarchy-themed Look Away menu with countdown, short and long breaks, postpone controls, and reminder toggle" width="420">

## What it does

- Work for **30 minutes**, then look away for **30 seconds**.
- Every fourth completed break lasts **3 minutes** instead: short → short → short → long.
- The bar displays whole minutes, then seconds during the final minute: `30`, `29`, … `2`, `60`, `59`, …
- A click-through heads-up appears **one minute before** a scheduled break and disappears after **8 seconds**.
- A click-through badge follows the pointer during the **last 5 seconds**.
- Each break shows a **stretch** you can do standing at your desk. A rendered figure demonstrates it for **7 seconds**, then dims so you can look into the distance while you do it. Short breaks show one move with a single line of instruction; long breaks walk through three one-minute moves, such as a pelvic tilt, a hip-flexor stretch and chin tucks. Moves rotate, so none repeats until all have shown. None arches the lower back.
- Every **10 minutes** of work, a click-through arrow sweeps up every screen for **5 seconds** as a nudge to sit up straight. It counts work time only, starts over after each break and on resume, and stays out of the way of the break heads-up and the final countdown.
- An opaque Wayland **overlay layer** covers every connected screen during breaks, including the bar and fullscreen apps. It is not a tiled or ordinary fullscreen application window.
- The break screen displays a large countdown and closes automatically when time is up. Then a fresh work session starts.
- **Skip in 5s → 4s → 3s → 2s → 1s**, with circular progress, becomes **Skip this break** after five seconds. The timer enforces the delay.
- **Wait 1 / 5 / 15 min** in both the bar menu and break overlay. During work this adds to the remaining time; during a break it postpones that same kind of break. Overlay controls unlock after five seconds.
- Left-click the eye countdown for the menu; right-click to pause or resume, or to start after a stop. Manual short and long breaks are available in the menu.

This first version has no idle detection, meeting detection, sounds, or analytics. The pointer position is queried locally only during the final countdown; no input is recorded.

## Install

Requires an Omarchy version with the Quickshell-based shell. There is nothing to build and no background program to manage: the plugin runs inside the Omarchy shell, so it starts whenever your desktop does.

```sh
omarchy plugin add https://github.com/bibstha/look_away_linux.git --enable
```

Remove it, keeping your YAML configuration:

```sh
omarchy plugin remove bibstha.look-away --yes
```

### Upgrading from the Rust version

The app used to be a Rust binary and a systemd user service under the plugin ID `local.look-away`. If you installed that version, remove it before adding the plugin:

```sh
systemctl --user disable --now look-away.service
rm -f ~/.config/systemd/user/look-away.service ~/.local/bin/look-away
rm -rf ~/.local/share/look-away
systemctl --user daemon-reload
omarchy plugin remove local.look-away --yes
```

## Configuration

Edit `~/.config/look-away/config.yaml` (or `$XDG_CONFIG_HOME/look-away/config.yaml`):

```yaml
work_duration: 30m
short_break: 30s
long_break: 3m
long_break_every: 4
warning_before: 60s
warning_duration: 8s
posture_every: 10m
posture_duration: 5s
stretches: true
```

Durations accept units such as `s`, `m`, and `h`. Work and break durations must be between one second and seven days. Set `long_break_every: 0` for manual long breaks only. Set either warning duration to `0s` to disable the heads-up. Set `stretches: false` for eye breaks without stretches, or list the moves you want, such as `stretches: pelvic_tilt, chin_tucks, hip_flexor` (see [Stretches](#stretches) for the names). Set `posture_every: 0s` to disable the posture nudge; `posture_duration` is at most 60 seconds and shorter than `posture_every`. The pointer badge remains enabled for the final five seconds.

Click **Reload configuration** in the menu, or run `omarchy-shell bibstha.look-away reload`. Reload validates the file and starts a fresh work session; a bad file leaves the running timer intact. Partial YAML files inherit defaults. Unknown keys are rejected to catch typos. A missing file uses defaults.

**Pause** freezes the work countdown; pausing during a break dismisses it and prepares a fresh work session, and **Resume** continues. An on-demand break resumes reminders.

Completed short breaks advance the cycle; a completed long break resets it. Skipping or postponing a break does not count it as completed. System suspend does not count as work time. Desktop locking is not detected in this version.

**Stop** turns Look Away off completely: no countdown and no breaks, through shell restarts and reboots, until you press **Start**, which begins a fresh work session and break cycle.

## Commands

The menu covers everyday use. The same actions are available from a terminal, or for your own key bindings, while the shell is running:

```sh
omarchy-shell bibstha.look-away status       # JSON snapshot
omarchy-shell bibstha.look-away shortBreak
omarchy-shell bibstha.look-away longBreak
omarchy-shell bibstha.look-away snooze 1     # Also accepts 5 or 15; adds minutes
omarchy-shell bibstha.look-away pause
omarchy-shell bibstha.look-away resume
omarchy-shell bibstha.look-away toggle     # Pause or resume
omarchy-shell bibstha.look-away stop
omarchy-shell bibstha.look-away start
omarchy-shell bibstha.look-away skip         # Only during breaks, after five seconds
omarchy-shell bibstha.look-away reload
```

## How it works

Like other service plugins, Look Away has one engine (`Service.qml`) per shell, and each bar's widget reads it. The engine also draws the overlays.

- **Sleep:** the countdown only counts time the machine is awake, so waking a laptop does not start a break.
- **Shell restarts:** Omarchy restarts its shell after updates, so the timer state is saved under `$XDG_RUNTIME_DIR`. A restart picks up where it left off. A reboot, or saved state older than two minutes, starts a fresh work session. Time while the shell is down does not count.
- **Crashes:** if the shell stops, so do the timer and overlays, and the bar is gone too, so a hidden timer cannot silently count breaks.

A configuration file with errors is reported in the menu. At startup the plugin runs on defaults; on reload the running timer is left alone.

The overlay is a reminder, not a security lock screen. Hyprland compositor shortcuts remain available.

## Stretches

The moves were chosen from occupational-health guidance (CCOHS, SafeWork NSW and NHS physiotherapy leaflets) for standing at a desk with no equipment or floor space:

- **Short breaks:** standing pelvic tilt, heel raises against a wall, side bends, shoulder rolls, chin tucks.
- **Long breaks:** a pelvic tilt, a hip-flexor stretch at the desk and chin tucks; or marching on the spot, a hamstring stretch on a low step and shoulder rolls.

To use only some of them, list their names in `stretches`. A long-break routine keeps the moves you chose and splits the break between them; with none of its moves chosen, it is skipped, and with no long-break moves at all, long breaks have no stretch.

| Name in `stretches` | Move | Breaks |
| --- | --- | --- |
| `pelvic_tilt` | Standing pelvic tilt | Short and long |
| `heel_raises` | Heel raises | Short |
| `side_bends` | Side bends | Short |
| `shoulder_rolls` | Shoulder rolls | Short and long |
| `chin_tucks` | Chin tucks | Short and long |
| `hip_flexor` | Hip-flexor stretch | Long |
| `hamstring` | Hamstring stretch | Long |
| `march` | March on the spot | Long |

The honest claim is modest: getting up and moving regularly eases the stiffness of long sitting. Stretches on a break are not a treatment for back pain, and the pelvic-tilt, hip-flexor, hamstring and marching instructions have not yet been reviewed by a physiotherapist. These are general stretches, not medical advice. If you have a back, neck or shoulder condition, or pain that persists, ask a health professional first. Move gently, and stop if anything hurts or you feel dizzy.

The figure is a gender-neutral MakeHuman mannequin in a plain T-shirt and jeans, posed and rendered in Blender by `tools/figures/render`. The mannequin and clothing come from MakeHuman's CC0 system assets; the frames in `stretches/` are part of this project under its MIT licence.

## Research and defaults

The [American Optometric Association recommends the 20-20-20 rule](https://www.aoa.org/healthy-eyes/eye-and-vision-conditions/computer-vision-syndrome/20-20-20-rule?sso=y): look at something 20 feet away for 20 seconds every 20 minutes. Its guidance also recommends longer rests after sustained computer use. [Oregon OSHA's workstation guide](https://ehs.oregonstate.edu/sites/ehs.oregonstate.edu/files/pdf/ergo/or-osha_evaluating_your_computer_workstation.pdf) describes frequent short breaks and longer breaks depending on work intensity.

The requested **30m / 30s / 3m every fourth break** is a configurable personal schedule, not a medically established prescription. For the common 20-20-20 reminder, set `work_duration: 20m` and `short_break: 20s`. A reminder app cannot establish that you actually looked away.

The compositor integration follows Quickshell's [PanelWindow](https://quickshell.org/docs/v0.2.0/types/Quickshell/PanelWindow/) and [WlrLayershell](https://quickshell.org/docs/v0.2.0/types/Quickshell.Wayland/WlrLayershell/) APIs.

## Development and verification

```sh
./tests/run              # Timer and configuration rules, under Node
./tests/service-restart  # The real service in a private Quickshell; needs a Wayland session
omarchy plugin validate .
```

`tests/run` covers display boundaries, automatic break cycling, warning timing, posture nudge timing, stretch rotation and timelines, pause/resume, stop/start, five-second skip enforcement, additive snoozing and preserved break types, sleep, saved state and configuration validation. `tests/service-restart` covers commands, failed reload recovery, surviving a restart, and Stop surviving a reboot. The bar widget and break screen are checked separately in a live Hyprland session.

Source layout:

- `Model.js`: timer rules and configuration parsing, with no QML.
- `Service.qml`: the running timer, saved state and IPC commands.
- `Overlays.qml`, `BreakView.qml`, `StretchCard.qml`, `Posture.qml`: the break screen and its stretch, heads-up, posture nudge and pointer badge.
- `stretches/`: the rendered stretch frames. `tools/figures/render` re-renders them with Blender in a Podman container; it downloads MakeHuman's Blender add-on and CC0 assets (about 330 MB) to `~/.cache/look-away-figures` and installs nothing on the host.
- `Widget.qml`: the bar widget and menu.

To try local changes, copy the plugin files into `~/.config/omarchy/plugins/bibstha.look-away/`. Then run `omarchy restart shell`: hot reload can leave the old service running.

MIT licensed.
