// Audio timeline panel — collapsible (web deviation). Collapsing stops
// playback so audio never plays without the visible waveform. No narration yet —
// a thin line that says so instead of the panel.
import { Waveform, formatMs } from '../../../lib/waveform';
import { IconChevronDown, IconChevronUp, IconPlay, IconReset, IconStop } from '../../../app/icons';
import { t } from '../../../app/i18n';
import type { useTimeline } from '../hooks/useTimeline';

export function TimelineMissing() {
  return <div class="edit-no-audio" role="note">{t('track_voice_missing')}</div>;
}

export function TimelinePanel({ timeline, fixed, collapsed, onCollapse }: {
  timeline: ReturnType<typeof useTimeline>;
  /** The narration of a page: no units, no handles, nothing to reset. */
  fixed: boolean;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
}) {
  const durationMs = Math.round((timeline.waveformData?.duration_sec ?? 0) * 1000);
  return (
    <div class={'edit-panel edit-panel--timeline' + (collapsed ? ' edit-panel--collapsed' : '')}>
      <button class="edit-panel__strip" type="button" aria-expanded={!collapsed} onClick={() => onCollapse(false)}>
        <span class="edit-panel__title">{t('track_voice')}</span>
        <span class="edit-panel__chev" aria-hidden="true"><IconChevronDown width={18} height={18} /></span>
      </button>
      <button class="edit-panel__collapse" type="button" aria-label={t('edit_collapse')} onClick={() => { timeline.stopPlayback(); onCollapse(true); }}>
        <IconChevronUp width={16} height={16} />
      </button>
      <div class="edit-timeline">
        <button class="edit-timeline__btn" type="button" aria-label={timeline.isPlaying ? t('timeline_stop') : t('timeline_play')} onClick={timeline.togglePlayback}>
          {timeline.isPlaying ? <IconStop width={22} height={22} /> : <IconPlay width={22} height={22} />}
        </button>
        <div class="edit-timeline__wave">
          <Waveform
            peaks={timeline.waveformData?.peaks ?? []}
            durationMs={durationMs}
            selection={timeline.selection}
            playbackSignal={timeline.playbackPos}
            onRangeChange={fixed ? undefined : timeline.handleRangeChange}
            onRangeChangeEnd={fixed ? undefined : timeline.handleRangeChangeEnd}
          />
          {/* Under the wave, not over it: the range of the unit and the whole length. */}
          <div class="edit-timeline__times">
            <span>{timeline.selection && `${formatMs(timeline.selection.startMs)} – ${formatMs(timeline.selection.endMs)}`}</span>
            <span>{durationMs > 0 && formatMs(durationMs)}</span>
          </div>
        </div>
        {!fixed && (
          <button class="edit-timeline__btn" type="button" aria-label={t('timeline_reset')} onClick={timeline.resetCurrentUnitTiming}>
            <IconReset width={22} height={22} />
          </button>
        )}
      </div>
    </div>
  );
}
