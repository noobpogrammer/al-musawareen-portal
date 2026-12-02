import { useRef } from 'react';
import { Plus, X } from 'lucide-react';

interface EquipmentListEditorProps {
  label: string;
  itemLabel: string;
  placeholder: string;
  items: string[];
  onChange: (items: string[]) => void;
}

export default function EquipmentListEditor({ label, itemLabel, placeholder, items, onChange }: EquipmentListEditorProps) {
  const lastInput = useRef<HTMLInputElement>(null);
  const rows = items.length ? items : [''];
  const lastIndex = rows.length - 1;
  const canAdd = Boolean(rows[lastIndex].trim());

  const addItem = () => {
    if (!canAdd) return;
    onChange([...rows, '']);
    requestAnimationFrame(() => lastInput.current?.focus());
  };

  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold text-[#5C130F]">{label}</legend>
      <div className="mt-1.5 space-y-2">
        {rows.map((item, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              ref={index === lastIndex ? lastInput : undefined}
              type="text"
              aria-label={`${itemLabel} ${index + 1}`}
              placeholder={placeholder}
              value={item}
              onChange={event => {
                const value = event.currentTarget.value;
                onChange(rows.map((entry, rowIndex) => rowIndex === index ? value : entry));
              }}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (index === lastIndex) addItem();
              }}
              className="w-full min-w-0 border border-editorial-border bg-editorial-bg px-3 py-2.5 text-sm text-editorial-ink focus:outline-none focus:ring-2 focus:ring-editorial-accent"
            />
            {rows.length > 1 || item ? (
              <button
                type="button"
                aria-label={`Remove ${itemLabel} ${index + 1}`}
                onClick={() => {
                  onChange(rows.filter((_, rowIndex) => rowIndex !== index));
                  requestAnimationFrame(() => lastInput.current?.focus());
                }}
                className="shrink-0 p-2 text-[#5C130F] hover:bg-[#5C130F]/10 focus-visible:outline-2 focus-visible:outline-[#BA8332]"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={!canAdd}
        onClick={addItem}
        className="mt-2 inline-flex items-center gap-1.5 px-1 py-1 text-sm font-semibold text-[#5C130F] hover:underline focus-visible:outline-2 focus-visible:outline-[#BA8332] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus aria-hidden="true" className="size-4" />
        Add {itemLabel}
      </button>
    </fieldset>
  );
}
