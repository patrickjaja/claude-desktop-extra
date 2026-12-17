# System info in the side panel

Opt-in Community feature: Settings -> Extra -> Community Features -> Code -> **System info in the side panel** (off by default, applies live). It adds a **System** section after **Changes** in a local Code session's side panel, with CPU, memory and disk use as bars.

Patch: [`add_feature_system_info.nim`](../patches/community/add_feature_system_info.nim). Anchors: [baseline/SYSTEM_INFO_ANCHORS.md](../baseline/SYSTEM_INFO_ANCHORS.md).

## Behavior

- **Where:** local Code sessions only (the route has `local_`). Cloud sessions and other pages get nothing.
- **Position:** right after **Changes**. When upstream hides Changes (a folder that is not a repository), the section sits after **Environment**. It has no reorder grip: upstream's section order does not know it.
- **Rows:** CPU (`load <1 min>` and %), Memory (`used / total GiB` and %), Disk (`<free> GiB free` and % of the session folder's file system).
- **Show more** (like Connectors, turns into **Show less**): one bar per CPU thread, the CPU model and thread count, the load average, the CPU temperature, available memory and cache, swap, and the disk's used and total size.
- **Temperature:** a plain number with a degree sign, in Fahrenheit by default (`136°F`). Settings -> the **Temperature unit** row under the switch changes it to Celsius. Without a CPU sensor (many VMs) the line is hidden.
- **Collapse:** the header collapses the section like upstream's; collapsed, it shows `CPU 3% · Mem 52% · Disk 81%`. Collapse and Show more are remembered per profile (page `localStorage`).
- **Colours:** bars are neutral below 85 %, amber from 85 to 94 %, and the theme's danger colour at 95 % and up.
- **Refresh:** every 2 s while the window is visible; no poll is sent while it is hidden. A poll that gets no answer stops blocking the next one after 8 s.
- **Switch off:** the section, its timer and its observer are removed from open windows straight away.

## How the numbers are read

All in the main process (`js/system_info_main.js`), answered to the page through the `cdbExtra` bridge (`cdb-system-info:sample`):

| Value | Source |
|---|---|
| CPU % | Busy share of the per-CPU times in `/proc/stat` between two samples (idle includes iowait, like top; `os.cpus()` is the fallback) (the first sample waits 250 ms). Not the load average. |
| Load, model, threads | `os.loadavg()`, `os.cpus()` (threads = its length) |
| Temperature | `/sys/class/hwmon`: coretemp `Package id 0`, else k10temp / zenpower `Tctl` / `Tdie`, else the thermal zone `x86_pkg_temp`, `cpu-thermal` or `soc-thermal` |
| Memory used | `os.totalmem() - os.freemem()`; on Linux `os.freemem()` is `MemAvailable`, so cache is not counted as used |
| Cache, swap | `/proc/meminfo` (`Buffers + Cached + SReclaimable`, `SwapTotal - SwapFree`) |
| Disk | `fs.statfs()` of the session folder: used = `blocks - bfree`, free = `bavail`, % = used / (used + free), like `df` |

The session folder comes from the Environment folder row (`~/Documents` + `briohr`). A folder that does not exist falls back to its nearest existing parent (at most 64 levels up), then the home folder. The answer to the page names no directory.

Disk, temperature and `/proc/meminfo` reads are asynchronous. Each probe runs once at a time, shared by every window, with a time limit: 3 s for the disk, 2 s for the sensor. A hung network mount shows `Disk —`, and that folder is not probed again for 5 minutes, so a stuck call never piles up in the main process. The sensor is looked up once per app run. The switch is read from the config files at most once a second. Units are GiB, like `free -h` and `df -h`.

## Config

`claude-desktop-extra.json` (written by Settings) or `claude-desktop-extra.jsonc` (wins and locks the setting):

```jsonc
{ "systemInfo": true, "systemInfoTempUnit": "C" }
```

`systemInfoTempUnit` is `"C"` or absent (Fahrenheit).

## Logs

- `claude-patches.log`: `[system-info] installed (main); systemInfo=<bool> unit=<F|C>`, `[system-info] refresh: ...`, `[system-info] temperature sensor: <path|none>`, `[system-info] disk probe did not answer in 3 s; that folder is skipped for 5 minutes`, and `[system-info] two disk probes are still waiting on their file systems; ...` (at most two probes wait on dead mounts; until one returns, or the app restarts, no folder shows disk use).
- `claude.ai-web.log`: `[cdb-system-info] anchor:<key>: ...` once per missed anchor, `[cdb-system-info] sample: ...` when a sample fails.
