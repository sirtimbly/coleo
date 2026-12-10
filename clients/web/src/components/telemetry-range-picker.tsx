import { useId, useState } from 'react';
import { Button, Input, Label, Popover } from '@heroui/react';
import { ChevronDown, Clock3, Loader2 } from 'lucide-react';

const MINUTE_MS = 60_000;
const PRESETS = [
  { minutes: 30, label: 'Last 30 minutes' },
  { minutes: 1440, label: 'Last 24 hours' },
] as const;
const rangeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

interface TelemetryRange {
  start: string;
  end: string;
  preset?: typeof PRESETS[number];
}

function presetRange(preset: typeof PRESETS[number]): TelemetryRange {
  const end = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
  return {
    start: new Date(end - preset.minutes * MINUTE_MS).toISOString(),
    end: new Date(end).toISOString(),
    preset,
  };
}

export function defaultTelemetryRange(): TelemetryRange {
  return presetRange(PRESETS[1]);
}

function toLocalValue(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * MINUTE_MS).toISOString().slice(0, 16);
}

function validateRange(start: number, end: number): string | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'Enter both start and end times.';
  if (end <= start) return 'Start must be before end.';
  if (end - start > 7 * 1440 * MINUTE_MS) return 'Select a range of 7 days or less.';
  return null;
}

interface TelemetryRangePickerProps {
  value: TelemetryRange;
  loading: boolean;
  onApply: (range: TelemetryRange) => void;
}

export function TelemetryRangePicker({ value, loading, onApply }: TelemetryRangePickerProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ start: '', end: '' });
  const start = Date.parse(draft.start);
  const end = Date.parse(draft.end);
  const error = validateRange(start, end);
  const exactRange = rangeFormatter.formatRange(new Date(value.start), new Date(value.end));
  const summary = value.preset?.label ?? exactRange;

  function apply(range: TelemetryRange) {
    onApply(range);
    setOpen(false);
  }

  return (
    <Popover isOpen={open} onOpenChange={(nextOpen) => {
      if (nextOpen) setDraft({ start: toLocalValue(value.start), end: toLocalValue(value.end) });
      setOpen(nextOpen);
    }}>
      <Button size="sm" variant="secondary" className="max-w-full gap-1.5"
        aria-label={`Time range: ${summary}`}>
        {loading ? <Loader2 aria-hidden className="shrink-0 motion-safe:animate-spin" /> : <Clock3 aria-hidden className="shrink-0" />}
        <span className="truncate tabular-nums" title={exactRange}>{summary}</span>
        <ChevronDown aria-hidden className="shrink-0 text-muted-foreground" />
      </Button>
      <Popover.Content placement="bottom end" className="w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <Popover.Dialog className="telemetry-filters space-y-3 p-3">
          <Popover.Heading className="text-sm font-semibold">Time range</Popover.Heading>
          <div className="grid grid-cols-2 gap-2">
            {PRESETS.map((preset) => (
              <Button key={preset.minutes} size="sm" variant={value.preset === preset ? 'secondary' : 'tertiary'}
                aria-pressed={value.preset === preset} onPress={() => apply(presetRange(preset))}>
                {preset.label}
              </Button>
            ))}
          </div>
          <form className="space-y-3 border-t border-border pt-3" onSubmit={(event) => {
            event.preventDefault();
            if (!error && !loading) apply({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
          }}>
            {(['start', 'end'] as const).map((key) => (
              <div key={key} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2">
                <Label htmlFor={`${id}-${key}`} className="text-muted-foreground">{key === 'start' ? 'Start' : 'End'}</Label>
                <Input id={`${id}-${key}`} fullWidth type="datetime-local" variant="secondary"
                  aria-invalid={Boolean(error)} aria-describedby={`${id}-hint`} value={draft[key]}
                  onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
              </div>
            ))}
            <p id={`${id}-hint`} aria-live="polite" className={`text-xs ${error ? 'text-danger' : 'text-muted-foreground'}`}>
              {error || 'Local time · Up to 7 days'}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onPress={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" isDisabled={Boolean(error) || loading}>Apply range</Button>
            </div>
          </form>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
