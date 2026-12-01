// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { useState, type ReactNode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleContext, type LocaleContextValue } from '@/context/LocaleContext';
import { CompanyMembershipRole, type Membership } from '@/types/domain';
import { newFormPerson, newFormStep, type FormStep } from '@/utils/taskSteps';
import { RoleChecklist } from './RoleChecklist';
import { TaskPeopleField } from './TaskPeople';

/*
  The pickers on a build whose API is NOT confirmed on 5b962b8 / 144564a —
  the production default. The five new roles are not offered (an API without
  the migrations would refuse them), but a role a record already holds is
  always shown and kept. The switched-on state: RolePickers.test.tsx.
*/
vi.hoisted(() => {
  vi.stubEnv('VITE_VIDEO_ROLES', 'false');
  vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', '');
});

afterEach(cleanup);

function inEnglish(children: ReactNode) {
  const value: LocaleContextValue = { lang: 'en', dir: 'ltr', setLang: () => {}, toggle: () => {}, t: (key) => key };
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

const NEW_COMPANY_LABELS = ['Supporter', 'Marketing manager', 'Video editor', 'Videographer', 'Software developer'];

describe('RoleChecklist — new roles switched off', () => {
  it('offers exactly the roles every API has', () => {
    render(inEnglish(<RoleChecklist value={[]} onChange={() => {}} />));
    const agency = screen.getByRole('group', { name: 'Agency team' });
    expect(within(agency).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual([
      'Account manager', 'Copywriter', 'Designer', 'Art director', 'Social media manager', 'Sales agent',
    ]);
    for (const label of NEW_COMPANY_LABELS) expect(screen.queryByRole('checkbox', { name: label })).not.toBeInTheDocument();
  });

  it('still shows a new role the member already holds — ticked — and keeps it when another role is added', async () => {
    const onChange = vi.fn();
    function Harness() {
      const [roles, setRoles] = useState<CompanyMembershipRole[]>([CompanyMembershipRole.SOFTWARE_DEVELOPER]);
      return <RoleChecklist value={roles} onChange={(next) => { setRoles(next); onChange(next); }} />;
    }
    render(inEnglish(<Harness />));
    expect(screen.getByRole('checkbox', { name: 'Software developer' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Supporter' })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('checkbox', { name: 'Designer' }));
    expect(onChange).toHaveBeenLastCalledWith(['SOFTWARE_DEVELOPER', 'DESIGNER']);
  });
});

const member = (userId: string, fullName: string, roles: CompanyMembershipRole[]): Membership => ({
  id: `m-${userId}`, companyId: 'c1', userId, roles, role: roles[0], status: 'ACTIVE',
  user: { id: userId, fullName, email: `${userId}@x.test` },
} as Membership);

const MEMBERS = [
  member('eddie', 'Eddie Editor', [CompanyMembershipRole.VIDEO_EDITOR, CompanyMembershipRole.DESIGNER]),
  member('dev', 'Dev Developer', [CompanyMembershipRole.SOFTWARE_DEVELOPER]),
];

function renderSteps(initial: FormStep[] = [newFormStep()]) {
  const changes: FormStep[][] = [];
  function Harness() {
    const [steps, setSteps] = useState<FormStep[]>(initial);
    return <TaskPeopleField value={steps} onChange={(next) => { setSteps(next); changes.push(next); }} members={MEMBERS} />;
  }
  render(inEnglish(<Harness />));
  return { changes, user: userEvent.setup() };
}

describe('TaskPeopleField — new roles switched off', () => {
  it('lists only the task roles every API has', () => {
    renderSteps();
    const options = within(screen.getByRole('combobox', { name: 'Role of person 1 on step 1' })).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['Choose a role…', 'Account Manager', 'Art Director', 'Designer', 'Copywriter', 'Content Creator', 'Social Media Manager', 'Sales Agent']);
  });

  it('still lists people who hold a new role, pre-picking a role it may send', async () => {
    const { changes, user } = renderSteps();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Person 1 on step 1' }), 'eddie');
    expect(changes.at(-1)?.[0].people[0]).toMatchObject({ userId: 'eddie', role: 'DESIGNER' });
  });

  it('leaves the role to choose for somebody whose only role is not offered yet', async () => {
    const { changes, user } = renderSteps();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Person 1 on step 1' }), 'dev');
    expect(changes.at(-1)?.[0].people[0]).toMatchObject({ userId: 'dev', role: '' });
    expect(screen.getByRole('combobox', { name: 'Role of person 1 on step 1' })).toHaveValue('');
  });

  it('keeps a saved step’s new role on screen and selected, so editing the task never drops it', () => {
    renderSteps([newFormStep([newFormPerson('dev', 'SOFTWARE_DEVELOPER')])]);
    const role = screen.getByRole('combobox', { name: 'Role of person 1 on step 1' });
    expect(role).toHaveValue('SOFTWARE_DEVELOPER');
    expect(within(role).getByRole('option', { name: 'Software Developer' })).toBeInTheDocument();
    expect(within(role).queryByRole('option', { name: 'Supporter' })).not.toBeInTheDocument();
  });
});
