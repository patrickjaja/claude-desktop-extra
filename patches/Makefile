# Build every patch source into a same-named executable next to it.
#
# Sources live in three category subdirectories:
#   linux/      Linux compatibility fixes (always on)
#   core/       always-on infrastructure (themes, extra settings, profiles)
#   community/  optional value-add features
#
# Usage:
#   make -j$(nproc)      # parallel build (default target = all)
#   make clean           # remove binaries and nim caches
#
# Each binary is rebuilt when its .nim source is newer; make drives the
# dep tracking. The orchestrator (scripts/apply_patches.py) runs
# the compiled binaries for each patch.
#
# Note on paths: the `../js/...` prerequisites below are relative to make's
# working directory (patches/), NOT to the source file. The staticRead paths
# inside the .nim sources are relative to the source file and therefore use
# `../../js/...`. Both must be kept in sync when a new snippet is embedded.

NIM       ?= nim
NIMFLAGS  ?= c -d:release --opt:speed --mm:orc --hints:off

SRCS := $(wildcard linux/*.nim community/*.nim core/*.nim)
BINS := $(SRCS:.nim=)

ifeq ($(strip $(SRCS)),)
$(error No patch sources found in linux/, community/ or core/ - run make from the patches/ directory)
endif

.PHONY: all clean
.DEFAULT_GOAL := all

all: $(BINS)

# `%` matches the full path, so $* keeps the subdirectory (e.g. linux/fix_app_quit)
# and each patch gets its own nimcache subtree.
%: %.nim
	@echo "  NIM  $@"
	@$(NIM) $(NIMFLAGS) --nimcache:.nimcache/$* -o:$@ $< > /dev/null

# JS snippets shared between patches. Nim embeds them via staticRead,
# so a change to the .js forces a rebuild of the binary.
linux/fix_computer_use_linux: \
  ../js/cu_linux_executor.js \
  ../js/cu_handler_injection.js \
  ../js/cu_mode_preamble.js \
  ../js/cu_ax_tools.js \
  ../js/cu_session_check.js \
  ../js/cu_display_target.js \
  ../js/cu_exec_ids.js \
  ../js/cu_consent.js \
  ../js/cu_share_stop.js \
  ../js/cu_wl_glow.js \
  ../js/executor_linux.js

community/add_feature_auto_archive_grace: ../js/auto_archive_grace.js
community/add_feature_auto_archive_grace_ion: ../js/auto_archive_grace_ui.js
community/add_feature_auto_archive_grace_web: \
  ../js/auto_archive_grace_web_main.js \
  ../js/auto_archive_grace_web_page.js
linux/fix_cowork_device_icon_web: \
  ../js/cowork_device_icon_web_main.js \
  ../js/cowork_device_icon_web_page.js
linux/fix_quick_write_hud_host: ../js/quick_write_hud_host.js
linux/fix_quick_write_settings_icon: \
  ../js/quick_write_settings_icon_main.js \
  ../js/quick_write_settings_icon_page.js

community/add_feature_autofix_merge_ready: ../js/autofix_merge_ready.js
community/add_feature_cu_escape_abort: ../js/cu_esc_watch.js

community/add_feature_autofix_post_merge: ../js/autofix_post_merge.js
community/add_feature_session_start_always_allow: ../js/session_start_permission.js

community/add_feature_dev_tools_toggle: ../js/dev_tools_toggle_main.js

linux/fix_cowork_font: ../js/fix_cowork_font.js

linux/fix_keep_awake_linux: ../js/keep_awake_inhibit.js

linux/fix_quick_entry_kde_portal_rebind: ../js/kde_global_shortcuts_rebind.js

linux/fix_quick_write_wayland: ../js/quick_write_wayland.js

linux/fix_renderer_clean_exit_reload: ../js/renderer_clean_exit.js

linux/fix_update_check_own_releases: ../js/update_check_own_releases.js

linux/fix_second_instance_diag: ../js/second_instance_diag.js

linux/fix_startup_settings: ../js/startup_session_restore_gate.js

linux/fix_tray_less_desktops: ../js/tray_host_probe.js

# Popout menus on Wayland: the main-process half embeds the injected page script.
linux/fix_popout_menus_wayland: \
  ../js/popout_frames_main.js \
  ../js/popout_frames_page.js

# Dictation waveform on Wayland: the main-process half embeds the page script.
linux/fix_dictation_waveform_wayland: \
  ../js/waveform_canvas_main.js \
  ../js/waveform_canvas_page.js

# No window controls: the patch embeds the synchronous pref reader AND the IPC
# half via staticRead, so a change to either has to rebuild the binary.
community/add_feature_window_controls: \
  ../js/window_controls_page.js \
  ../js/window_controls_pref.js \
  ../js/window_controls_main.js

community/add_feature_window_transparency: ../js/window_transparency.js

community/add_feature_allow_non_anthropic_models: ../js/allow_non_anthropic_models.js

# Files quick open: the worker patch embeds the multi-piece search helper; the
# main patch embeds the main-process module AND the page script; the bridge
# patch embeds the preload snippet.
community/add_feature_files_quick_open_worker: ../js/files_quick_open_worker.js

community/add_feature_files_quick_open: \
  ../js/files_quick_open_main.js \
  ../js/files_quick_open_page.js

community/add_feature_files_quick_open_bridge: ../js/files_quick_open_bridge.js

# Custom models: the patch embeds the main-process module and the routing
# gateway via staticRead, so a change to either has to rebuild the binary.
community/add_feature_custom_models: \
  ../js/custom_models_main.js \
  ../js/custom_models_gateway.js

# Load large sessions in full: the main patch embeds the main-process module, the
# worker patch embeds the helper it prepends to the heavy-work worker.
community/add_feature_transcript_limits: ../js/transcript_limits_main.js

community/add_feature_transcript_limits_worker: ../js/transcript_limits_worker.js

# Theme patch embeds the spinner-reshape installer (swaps the loading-star SVG
# for the active theme's custom shape), the animated SVG backdrop scenes +
# injector, and the bundled community + gaming + linux + scene
# palette collections via staticRead.
core/add_feature_custom_themes: \
  ../js/spinner_injector.js \
  ../js/backdrop_scenes.js \
  ../js/backdrop_injector.js \
  ../js/community_themes.json \
  ../js/gaming_themes.json \
  ../js/linux_themes.json \
  ../js/scene_themes.json

# Theme picker embeds its page + preload + backdrop scenes via staticRead.
community/add_feature_theme_picker: \
  ../js/theme_picker_page.html \
  ../js/theme_picker_preload.js \
  ../js/backdrop_scenes.js

# Extra settings area: main-process half embeds the injected page script and its
# stylesheet; the bridge half embeds the preload snippet.
core/add_feature_extra_settings: \
  ../js/sender_guard.js \
  ../js/ollama_probe.js \
  ../js/extra_settings_main.js \
  ../js/extra_settings_page.js \
  ../js/extra_settings_page.css

core/add_feature_extra_settings_bridge: ../js/extra_settings_bridge.js

# Chat page kit: the main-process half embeds the shared page helper.
core/add_feature_chat_page_kit: \
  ../js/chat_page_kit_main.js \
  ../js/chat_page_kit_page.js

core/add_feature_about_extra: \
  ../js/about_extra_main.js \
  ../js/about_extra_page.js \
  ../js/about_extra_page.css

# The flag catalog the Extra settings page renders is parsed out of this file's
# .jsonc template at runtime.
core/add_growthbook_overrides: ../js/growthbook_overrides.js

core/fix_profile_app_identity: ../js/profile_app_identity.js

core/add_tool_path_resolver: ../js/tool_path.js

linux/fix_open_external_tool_path: ../js/open_external_tool_path.js

community/add_feature_github_alerts: \
  ../js/github_alerts_main.js \
  ../js/github_alerts_page.js \
  ../js/github_alerts.css

# Read replies aloud: the rules go in front of the page script.
community/add_feature_auto_read_aloud: \
  ../js/auto_read_aloud_main.js \
  ../js/auto_read_aloud_rules.js \
  ../js/auto_read_aloud_page.js

# Export chat: the formatter and the page half share one closure.
community/add_feature_chat_export: \
  ../js/chat_export_main.js \
  ../js/chat_export_format.js \
  ../js/chat_export_page.js

# Instruction presets: the page script is embedded into the main module.
community/add_feature_prefs_presets: \
  ../js/prefs_presets_main.js \
  ../js/prefs_presets_page.js

community/add_feature_model_favorites: \
  ../js/model_favorites_main.js \
  ../js/model_favorites_page.js \
  ../js/model_favorites.css

community/add_feature_sidebar_sessions: \
  ../js/sidebar_sessions_main.js \
  ../js/sidebar_sessions_page.js \
  ../js/sidebar_sessions.css

community/add_feature_system_info: \
  ../js/system_info_main.js \
  ../js/system_info_page.js

community/add_feature_custom_shortcuts: \
  ../js/custom_shortcuts_main.js \
  ../js/custom_shortcuts_page.js

community/add_feature_jira_tracker: \
  ../js/jira_tracker_adf.js \
  ../js/jira_tracker_client.js \
  ../js/jira_tracker_store.js \
  ../js/jira_tracker_prompt.js \
  ../js/jira_tracker_send.js \
  ../js/jira_tracker_view.js \
  ../js/jira_tracker_main.js \
  ../js/jira_tracker_page.html \
  ../js/jira_tracker_page.js \
  ../js/jira_tracker_preload.js \
  ../js/jira_tracker_web_page.js


clean:
	@rm -rf $(BINS) .nimcache
