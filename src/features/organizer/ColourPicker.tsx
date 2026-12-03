import { useEffect, useRef, useState } from 'react';

const colours = [
  ['Black', '#000000'],
  ['Grey', '#808080'],
  ['Silver', '#c0c0c0'],
  ['White', '#ffffff'],
  ['Red', '#ff0000'],
  ['Maroon', '#800000'],
  ['Orange', '#ff8000'],
  ['Yellow', '#ffff00'],
  ['Olive', '#808000'],
  ['Lime', '#00ff00'],
  ['Green', '#008000'],
  ['Cyan', '#00ffff'],
  ['Teal', '#008080'],
  ['Blue', '#0000ff'],
  ['Navy', '#000080'],
  ['Purple', '#800080'],
] as const;
export function ColourPicker({
  value,
  disabled,
  label = 'Text colour',
  onChange,
}: {
  value: string;
  label?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const root = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current
      ?.querySelector<HTMLButtonElement>('.colour-swatches button')
      ?.focus();
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div
      ref={root}
      className="colour-picker"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="ui-icon-button"
        aria-label={`Choose ${label.toLowerCase()}`}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          const rect = button.current!.getBoundingClientRect();
          setPosition({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 256)),
            top: Math.max(
              8,
              Math.min(rect.bottom + 8, window.innerHeight - 280),
            ),
          });
          setOpen(!open);
        }}
      >
        <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="3"
            fill={value}
            stroke="#7b9688"
          />
        </svg>
      </button>
      <input
        ref={input}
        className="native-colour-input"
        type="color"
        aria-label={label}
        tabIndex={-1}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {open && (
        <div
          className="colour-popover"
          role="dialog"
          aria-label={
            label === 'Text colour' ? 'Text colours' : `${label} palette`
          }
          style={position}
        >
          <div className="colour-swatches">
            {colours.map(([label, colour]) => (
              <button
                type="button"
                key={colour}
                aria-label={label}
                title={label}
                aria-pressed={value.toLowerCase() === colour}
                onClick={() => {
                  onChange(colour);
                  setOpen(false);
                  button.current?.focus();
                }}
              >
                <span style={{ background: colour }} />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="custom-colour"
            onClick={() => {
              setOpen(false);
              input.current?.click();
            }}
          >
            Custom colour...
          </button>
        </div>
      )}
    </div>
  );
}
