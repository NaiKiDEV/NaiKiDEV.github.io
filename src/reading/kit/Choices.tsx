import { useId, useRef, type KeyboardEvent } from "react";

export interface Choice<K extends string> {
  readonly id: K;
  readonly label: string;
}

interface ChoicesProps<K extends string> {
  readonly name: string;
  readonly choices: readonly Choice<K>[];
  readonly value: K;
  readonly onChange: (value: K) => void;
}

const STEP: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function Choices<K extends string>({ name, choices, value, onChange }: ChoicesProps<K>) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = STEP[event.key];
    const target =
      event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : step === undefined ? null : (index + step + choices.length) % choices.length;
    if (target === null) return;
    const choice = choices[target];
    if (!choice) return;
    event.preventDefault();
    onChange(choice.id);
    refs.current[target]?.focus();
  };

  return (
    <div className="rd-choices">
      <span className="rd-choices-name" id={id}>
        {name}
      </span>
      <div className="rd-choices-set" role="radiogroup" aria-labelledby={id}>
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
              className="rd-choice"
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
