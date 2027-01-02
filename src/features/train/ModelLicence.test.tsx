import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import type { TrainingContract } from './contract.ts';
import { ModelLicence } from './ModelLicence.tsx';

const contract = contractFixture as unknown as TrainingContract;
const licence = contract.families.find((family) => family.id === 'ultralytics.detect')!.licence!;

describe('the compact licence line of the Train tool panel', () => {
  it('words the line as the code and the hosted-use consequence, with the warning icon when the licence warns', () => {
    render(<ModelLicence compact licence={licence} contract={contract} loading={false} failed={false} />);
    expect(screen.getByText(/AGPL-3\.0: Commercial hosted use needs an agreement with the vendor/, { selector: '.licence-text' })).toBeInTheDocument();
    expect(document.querySelector('.licence-compact-line > svg')).not.toBeNull();
  });

  it('shows the code without the warning icon when the licence has no warning', () => {
    const permissive = { ...licence, warning: undefined, commercialHostedUse: 'yes' };
    render(<ModelLicence compact licence={permissive} contract={contract} loading={false} failed={false} />);
    expect(screen.getByText(/AGPL-3\.0: Commercial hosted use is allowed/, { selector: '.licence-text' })).toBeInTheDocument();
    expect(document.querySelector('.licence-compact-line > svg')).toBeNull();
  });

  it('keeps the family warning behind its chevron, and opens the record and the warning with it', async () => {
    render(<ModelLicence compact licence={licence} contract={contract} loading={false} failed={false} />);
    expect(document.querySelector('.licence-details')).toHaveAttribute('hidden');
    expect(screen.queryByText(/A model trained with this family/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(document.querySelector('.licence-details')).not.toHaveAttribute('hidden');
    expect(screen.getByText(/A model trained with this family/)).toBeInTheDocument();
  });
});
