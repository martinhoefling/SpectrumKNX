import React from 'react';

import {
  checkStateToTristate,
  resolveTristateClick,
  type Tristate,
  type TristateTarget,
} from '../utils/tristate';

const CheckMark: React.FC = () => (
  <svg className="tri-checkbox__mark" viewBox="0 0 8 8" fill="none" aria-hidden>
    <path d="M1.5 4L3.5 6L6.5 2" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export type TriCheckboxProps = {
  state: Tristate | 'checked' | 'partial' | 'unchecked';
  onChange: (target: TristateTarget, e: React.MouseEvent) => void;
  label?: string;
  title?: string;
  className?: string;
  /** Locked / dimmed — click is a no-op. */
  disabled?: boolean;
};

function normalizeState(state: TriCheckboxProps['state']): Tristate {
  if (state === 'checked' || state === 'unchecked' || state === 'partial') {
    return checkStateToTristate(state);
  }
  return state;
}

export const TriCheckbox: React.FC<TriCheckboxProps> = ({
  state, onChange, label, title, className, disabled = false,
}) => {
  const tri = normalizeState(state);
  const ariaChecked = tri === 'on' ? true : tri === 'partial' ? 'mixed' : false;

  return (
    <div
      role="checkbox"
      aria-checked={ariaChecked}
      aria-disabled={disabled || undefined}
      aria-label={label}
      title={title}
      className={[
        'tri-checkbox',
        tri === 'on' ? 'tri-checkbox--on' : '',
        tri === 'partial' ? 'tri-checkbox--partial' : '',
        disabled ? 'tri-checkbox--disabled' : '',
        className,
      ].filter(Boolean).join(' ')}
      onClick={e => {
        e.stopPropagation();
        if (disabled) return;
        onChange(resolveTristateClick(tri, e), e);
      }}
    >
      {(tri === 'on' || tri === 'partial') && <CheckMark />}
    </div>
  );
};
