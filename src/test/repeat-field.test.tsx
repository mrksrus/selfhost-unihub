import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RepeatField } from '@/components/calendar/RepeatField';
import type { RepeatRule } from '@/components/calendar/repeat';

function Field() {
  const [rule, setRule] = useState<RepeatRule | null>({ freq: 'DAILY', interval: 2 });
  return <><RepeatField value={rule} start={new Date('2026-06-09T09:00')} onChange={setRule} /><output aria-label="Rule">{JSON.stringify(rule)}</output></>;
}

describe('the custom repeat', () => {
  it('lets the interval be empty while it is typed, and asks for one on save', () => {
    render(<Field />);
    const every = screen.getByRole('spinbutton', { name: 'Every how many' }) as HTMLInputElement;
    fireEvent.change(every, { target: { value: '' } });
    expect(every.value).toBe('');
    expect(screen.getByLabelText('Rule'), 'not 1 while it is empty').toHaveTextContent('"interval":2');
    expect(every.validity.valueMissing).toBe(true);
    fireEvent.change(every, { target: { value: '3' } });
    expect(every.value).toBe('3');
    expect(screen.getByLabelText('Rule')).toHaveTextContent('"interval":3');
  });
});
