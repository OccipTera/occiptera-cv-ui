import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field, SearchInput, TextInput } from './Field.tsx';

describe('Field', () => {
  it('names the input with its label', () => {
    render(
      <Field label="Class name">
        <TextInput />
      </Field>,
    );
    expect(screen.getByLabelText('Class name')).toBeInTheDocument();
  });

  it('describes the input with the hint and the error', () => {
    render(
      <Field label="Class name" hint="Lowercase, no spaces." error="Required.">
        <TextInput />
      </Field>,
    );
    const input = screen.getByLabelText('Class name');
    const describedBy = input.getAttribute('aria-describedby') ?? '';
    const hint = screen.getByText('Lowercase, no spaces.');
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Required.');
    expect(describedBy).toContain(hint.id);
    expect(describedBy).toContain(error.id);
  });

  it('gives the error the alert role', () => {
    render(
      <Field label="Class name" error="Required.">
        <TextInput />
      </Field>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Required.');
  });

  it('marks the input invalid when there is an error', () => {
    render(
      <Field label="Class name" error="Required.">
        <TextInput />
      </Field>,
    );
    expect(screen.getByLabelText('Class name')).toHaveAttribute('aria-invalid', 'true');
  });

  it('leaves the input valid without an error', () => {
    render(
      <Field label="Class name">
        <TextInput />
      </Field>,
    );
    expect(screen.getByLabelText('Class name')).not.toHaveAttribute('aria-invalid');
  });

  it('renders a searchbox for SearchInput', () => {
    render(
      <Field label="Search frames">
        <SearchInput />
      </Field>,
    );
    expect(screen.getByRole('searchbox', { name: 'Search frames' })).toBeInTheDocument();
  });
});
