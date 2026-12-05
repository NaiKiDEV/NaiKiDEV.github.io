import { useId, useRef, type KeyboardEvent } from "react";

export interface Choice<K extends string> {
  readonly id: K;
  readonly label: string;
}

export interface ConditionProps<K extends string> {
  readonly label: string;
  readonly choices: readonly Choice<K>[];
  readonly value: K;
  readonly onChange: (value: K) => void;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function Condition<K extends string>({ label, choices, value, onChange }: ConditionProps<K>) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = STEP[event.key];
    const target = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : step === undefined ? null : (index + step + choices.length) % choices.length;
    if (target === null) return;
    event.preventDefault();
    onChange(choices[target].id);
    refs.current[target]?.focus();
  };

  return (
    <div className="tk-condition">
      <span className="tk-condition-label" id={id}>
        {label}
      </span>
      <div className="tk-choices" role="radiogroup" aria-labelledby={id}>
        {choices.map((choice, index) => {
          const checked = choice.id === value;
          return (
            <button
              key={choice.id}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className="tk-choice"
              onClick={() => onChange(choice.id)}
              onKeyDown={(event) => onKey(event, index)}
            >
              {choice.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
