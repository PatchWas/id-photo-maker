// Small controls shared by the editor's panels.
import { t } from '../i18n';
import { rangeFill } from '../lib/rangeFill';

export function OptionalTag() {
  return <p className="m-0 self-start rounded-full bg-warn/12 px-3 py-1 text-xs font-semibold text-warn">{t.optionalNotOfficial}</p>;
}

export function Slider(props: { id: string; label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; help?: string; disabled?: boolean; unit?: string }) {
  return (
    <div className="flex flex-col">
      <label htmlFor={props.id} className={`flex justify-between text-sm font-medium ${props.disabled ? 'opacity-50' : ''}`}>
        {props.label} <span className="font-normal tabular-nums text-muted">{props.value}{props.unit ?? ''}</span>
      </label>
      <input id={props.id} type="range" style={rangeFill(props.value, props.min, props.max)} min={props.min} max={props.max} step={props.step} value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(+e.target.value)} />
      {props.help && <p className="m-0 text-xs text-muted">{props.help}</p>}
    </div>
  );
}
