#!/bin/sh
# ydotool wrapper — installed as /usr/local/bin/ydotool, shadowing /usr/bin/ydotool in PATH.
#
# Intercepts `ydotool type` and pastes via the clipboard instead of typing keystrokes.
# This is not a preference — on GNOME/Wayland it's the only thing that works:
#   * `ydotool type` emits raw US keycodes, so it cannot produce Czech diacritics at all
#     and mangles even ASCII while the cz+qwerty layout is active.
#   * `wtype` needs the virtual-keyboard protocol, which Mutter does not implement.
#
# The clipboard is saved before the paste and restored afterwards, so dictating no longer
# destroys whatever you had copied. Everything except `type` is passed straight through.

if [ "$1" != "type" ]; then
    exec /usr/bin/ydotool "$@"
fi
shift
[ "$1" = "--" ] && shift
text="$*"

# How long to wait after Ctrl+V before restoring the old clipboard. The target app requests
# the data within milliseconds of the keypress, so this is a wide margin — but if it were
# ever too short, the app would read the *restored* content and paste the wrong text.
# Restoring cannot be synchronised properly: wl-copy --paste-once would report exactly when
# the paste happened, but GNOME's clipboard manager reads the selection itself and consumes
# that single serve immediately, so the signal is worthless here.
restore_delay="${YDOTOOL_CLIP_RESTORE_DELAY:-0.5}"

# --- save the current clipboard -------------------------------------------------
# One MIME type is restored, not the full set an app may offer: preferring plain UTF-8 text
# covers the common case. Multi-type offers (e.g. PhpStorm's Java cookie plus a dozen text
# encodings) cannot be reproduced faithfully by wl-copy.
# Only text is restored. Re-offering an image (e.g. a multi-MB screenshot) makes the Clipboard
# Indicator extension process it inside gnome-shell, freezing the desktop for ~10 s — and the
# target app then serves its Ctrl+V only after the restore, pasting the image (or nothing)
# instead of the transcript. A non-text clipboard is left holding the transcript.
saved="$(mktemp)"
saved_type=""
keep=""
types="$(wl-paste --list-types 2>/dev/null)"
if [ -n "$types" ]; then
    # Try every text type in order of preference and keep the first that has content.
    # One offered type may be empty: X11 apps bridged by Mutter (e.g. Warp) offer both
    # `text/plain;charset=utf-8` with the text and `text/plain;charset=UTF-8` with nothing.
    candidates="$(
        printf '%s\n' "$types" | grep -x  'text/plain;charset=utf-8'
        printf '%s\n' "$types" | grep -ix 'text/plain;charset=utf-8'
        printf '%s\n' "$types" | grep -x  'UTF8_STRING'
        printf '%s\n' "$types" | grep -ix 'text/plain'
        printf '%s\n' "$types" | grep -i  '^text/\|^STRING$'
    )"
    if [ -n "$candidates" ]; then
        while IFS= read -r t; do
            if wl-paste --no-newline --type "$t" > "$saved" 2>/dev/null && [ -s "$saved" ]; then
                saved_type="$t"
                break
            fi
        done <<EOF
$candidates
EOF
        [ -z "$saved_type" ] && keep=1                     # text offered but unreadable: don't clear it
    else
        keep=1                                             # non-text: don't touch it afterwards
    fi
fi

# --- paste the new text ---------------------------------------------------------
printf '%s' "$text" | wl-copy
sleep 0.25                                                 # let wl-copy own the selection
/usr/bin/ydotool key --key-delay 100 29:1 47:1 47:0 29:0   # Ctrl+V
rc=$?

# --- put the old clipboard back -------------------------------------------------
sleep "$restore_delay"
if [ -n "$keep" ]; then
    :                                                      # leave the transcript in place
elif [ -n "$saved_type" ] && [ -s "$saved" ]; then
    wl-copy --type "$saved_type" < "$saved"
else
    wl-copy --clear                                        # it was empty before; leave it empty
fi
rm -f "$saved"

exit $rc
