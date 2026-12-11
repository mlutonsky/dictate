// Overlay shown on the primary monitor while the dictate daemon records or transcribes.
// The daemon publishes its state in STATE_FILE ("recording cs" / "transcribing cs"; no file =
// idle). The overlay lives in the shell's own stage, so it never takes focus and lets clicks
// through — a regular window would steal focus from the window the text is pasted into.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const STATE_FILE = '/tmp/dictate_state';
const BAR_PERIODS = [420, 560, 380, 640, 480];
const BAR_MIN_SCALE = 0.25;
const BOTTOM_MARGIN = 110;

export default class DictateIndicator extends Extension {
    enable() {
        this._bars = BAR_PERIODS.map(() => {
            const bar = new St.Widget({style_class: 'dictate-bar', y_align: Clutter.ActorAlign.CENTER});
            bar.set_pivot_point(0.5, 0.5);
            return bar;
        });
        const bars = new St.BoxLayout({style_class: 'dictate-bars', y_align: Clutter.ActorAlign.CENTER});
        this._bars.forEach(bar => bars.add_child(bar));

        this._label = new St.Label({style_class: 'dictate-label', y_align: Clutter.ActorAlign.CENTER});
        this._pill = new St.BoxLayout({style_class: 'dictate-pill', reactive: false, visible: false, opacity: 0});
        this._pill.add_child(new St.Icon({
            icon_name: 'audio-input-microphone-symbolic',
            style_class: 'dictate-icon',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._pill.add_child(bars);
        this._pill.add_child(this._label);
        Main.uiGroup.add_child(this._pill);

        this._monitor = Gio.File.new_for_path(STATE_FILE).monitor_file(Gio.FileMonitorFlags.NONE, null);
        this._monitor.connect('changed', () => this._sync());
        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => this._place());
        this._sync();
    }

    disable() {
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._monitor.cancel();
        this._pill.destroy();
        this._pill = this._bars = this._label = this._monitor = null;
    }

    _readState() {
        try {
            const [, bytes] = GLib.file_get_contents(STATE_FILE);
            return new TextDecoder().decode(bytes).trim().split(/\s+/);
        } catch {
            return [];
        }
    }

    _sync() {
        const [state, lang = ''] = this._readState();
        this._pill.remove_all_transitions();
        this._bars.forEach(bar => {
            bar.remove_all_transitions();
            bar.scale_y = BAR_MIN_SCALE;
        });

        if (state !== 'recording' && state !== 'transcribing') {
            this._pill.ease({
                opacity: 0,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._pill.hide(),
            });
            return;
        }

        this._label.text = lang.toUpperCase();
        this._pill.remove_style_class_name(state === 'recording' ? 'transcribing' : 'recording');
        this._pill.add_style_class_name(state);
        this._pill.show();
        this._place();

        if (state === 'recording') {
            this._pill.ease({opacity: 255, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this._bars.forEach((bar, i) => bar.ease({
                scale_y: 1,
                duration: BAR_PERIODS[i],
                mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                autoReverse: true,
                repeatCount: -1,
            }));
        } else {
            this._pill.opacity = 255;
            this._pill.ease({
                opacity: 120,
                duration: 600,
                mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                autoReverse: true,
                repeatCount: -1,
            });
        }
    }

    _place() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!this._pill.visible || !monitor)
            return;
        const [, width] = this._pill.get_preferred_width(-1);
        const [, height] = this._pill.get_preferred_height(width);
        this._pill.set_position(
            Math.round(monitor.x + (monitor.width - width) / 2),
            Math.round(monitor.y + monitor.height - height - BOTTOM_MARGIN));
    }
}
