import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly sublabel?: string;
}

interface SelectProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly SelectOption[];
  readonly className?: string;
  readonly size?: 'sm' | 'md';
  readonly ariaLabel?: string;
}

export function Select({
  value,
  onChange,
  options,
  className = '',
  size = 'md',
  ariaLabel,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const padding = size === 'sm' ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm';

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border bg-[#FAF9F6] text-left font-medium text-[#141413] outline-none transition ${padding} ${
          open
            ? 'border-[#141413] bg-white ring-2 ring-[#141413]/5'
            : 'border-[#E7E5E0] hover:border-stone-300 hover:bg-white'
        }`}
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#6B6860] transition-transform duration-150 ${
            open ? 'rotate-180 text-[#141413]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-64 min-w-[11rem] overflow-y-auto rounded-xl border border-[#E7E5E0] bg-white p-1 shadow-lg shadow-black/5"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                  size === 'sm' ? 'text-xs' : 'text-sm'
                } ${
                  isSelected
                    ? 'bg-[#FAF9F6] font-medium text-[#141413]'
                    : 'text-[#6B6860] hover:bg-[#FAF9F6] hover:text-[#141413]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{opt.label}</div>
                  {opt.sublabel && (
                    <div className="truncate text-[11px] font-normal text-[#8C887E]">
                      {opt.sublabel}
                    </div>
                  )}
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#141413]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
