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
  The five roles added on 30 Nov 2026 — VIDEO_EDITOR, VIDEOGRAPHER (backend
  5b962b8), SUPPORTER, MARKETING_MANAGER, SOFTWARE_DEVELOPER (144564a) — in
  the pickers: the company-role checklist (members table, employee "assign to
  client", client panel) and the task-role dropdown of every step.
*/

const NEW_COMPANY_ROLES: Array<[string, string]> = [
  ['Supporter', 'داعم'],
  ['Marketing manager', 'مدير التسويق'],
  ['Video editor', 'محرر فيديو'],
  ['Videographer', 'مصوّر فيديو'],
  ['Software developer', 'مطوّر برمجيات'],
];

// Both role releases switched on, as on an API confirmed on 144564a. The off state: RolePickersGated.test.tsx.
vi.hoisted(() => {
  vi.stubEnv('VITE_VIDEO_ROLES', 'true');
  vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', 'true');
});

afterEach(cleanup);

function inLanguage(lang: 'en' | 'ar', children: ReactNode) {
  const value: LocaleContextValue = { lang, dir: lang === 'ar' ? 'rtl' : 'ltr', setLang: () => {}, toggle: () => {}, t: (key) => key };
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

describe('RoleChecklist — company roles', () => {
  it('offers all five in the agency group, not with the client’s people', () => {
    render(inLanguage('en', <RoleChecklist value={[]} onChange={() => {}} />));
    const agency = screen.getByRole('group', { name: 'Agency team' });
    for (const [english] of NEW_COMPANY_ROLES) {
      expect(within(agency).getByRole('checkbox', { name: english })).toBeInTheDocument();
    }
    const client = screen.getByRole('group', { name: "The client's own people" });
    expect(within(client).getAllByRole('checkbox').map((box) => box.getAttribute('aria-label') ?? box.closest('label')?.textContent))
      .toEqual(['Client owner', 'Client reviewer']);
  });

  it('ticks them in click order, so the first becomes the main role', async () => {
    const onChange = vi.fn();
    function Harness() {
      const [roles, setRoles] = useState<CompanyMembershipRole[]>([]);
      return <RoleChecklist value={roles} onChange={(next) => { setRoles(next); onChange(next); }} />;
    }
    render(inLanguage('en', <Harness />));
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: 'Videographer' }));
    await user.click(screen.getByRole('checkbox', { name: 'Video editor' }));
    expect(onChange).toHaveBeenLastCalledWith(['VIDEOGRAPHER', 'VIDEO_EDITOR']);
    expect(screen.getByText(/Main role:/)).toHaveTextContent('Main role: Videographer.');
  });

  it('reads them in Arabic', () => {
    render(inLanguage('ar', <RoleChecklist value={[]} onChange={() => {}} />));
    for (const [, arabic] of NEW_COMPANY_ROLES) {
      expect(screen.getByRole('checkbox', { name: arabic })).toBeInTheDocument();
    }
  });
});

const member = (userId: string, fullName: string, roles: CompanyMembershipRole[]): Membership => ({
  id: `m-${userId}`, companyId: 'c1', userId, roles, role: roles[0], status: 'ACTIVE',
  user: { id: userId, fullName, email: `${userId}@x.test` },
} as Membership);

const MEMBERS = [
  member('vera', 'Vera Videographer', [CompanyMembershipRole.VIDEOGRAPHER]),
  member('eddie', 'Eddie Editor', [CompanyMembershipRole.VIDEO_EDITOR]),
  member('amy', 'Amy Manager', [CompanyMembershipRole.ACCOUNT_MANAGER]),
  member('sam', 'Sam Supporter', [CompanyMembershipRole.SUPPORTER]),
  member('mia', 'Mia Marketing', [CompanyMembershipRole.MARKETING_MANAGER]),
  member('dev', 'Dev Developer', [CompanyMembershipRole.SOFTWARE_DEVELOPER]),
];

function renderSteps(lang: 'en' | 'ar' = 'en', initial: FormStep[] = [newFormStep()]) {
  const changes: FormStep[][] = [];
  function Harness() {
    const [steps, setSteps] = useState<FormStep[]>(initial);
    return <TaskPeopleField value={steps} onChange={(next) => { setSteps(next); changes.push(next); }} members={MEMBERS} />;
  }
  render(inLanguage(lang, <Harness />));
  return { changes, user: userEvent.setup() };
}

describe('TaskPeopleField — the task-role dropdown', () => {
  it('lists all five new roles, in the API’s order', () => {
    renderSteps();
    const roleSelect = screen.getByRole('combobox', { name: 'Role of person 1 on step 1' });
    const options = within(roleSelect).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual([
      'Choose a role…', 'Account Manager', 'Supporter', 'Marketing Manager', 'Art Director', 'Designer',
      'Video Editor', 'Videographer', 'Software Developer', 'Copywriter', 'Content Creator', 'Social Media Manager', 'Sales Agent',
    ]);
  });

  it('pre-picks Videographer for a videographer and Video Editor for an editor', async () => {
    const { changes, user } = renderSteps();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Person 1 on step 1' }), 'vera');
    expect(changes.at(-1)?.[0].people[0]).toMatchObject({ userId: 'vera', role: 'VIDEOGRAPHER' });
    expect(screen.getByRole('combobox', { name: 'Role of person 1 on step 1' })).toHaveValue('VIDEOGRAPHER');
  });

  it('carries the two-step video flow: Videographer shoots, then Video Editor edits', () => {
    const steps = [
      newFormStep([newFormPerson('vera', 'VIDEOGRAPHER')]),
      { ...newFormStep([newFormPerson('eddie', 'VIDEO_EDITOR')]), approverId: 'amy' },
    ];
    renderSteps('en', steps);
    expect(screen.getByRole('combobox', { name: 'Role of person 1 on step 1' })).toHaveValue('VIDEOGRAPHER');
    expect(screen.getByRole('combobox', { name: 'Role of person 1 on step 2' })).toHaveValue('VIDEO_EDITOR');
  });

  it.each([
    ['sam', 'SUPPORTER'],
    ['mia', 'MARKETING_MANAGER'],
    ['dev', 'SOFTWARE_DEVELOPER'],
  ])('pre-picks the matching role for %s (%s)', async (userId, role) => {
    const { changes, user } = renderSteps();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Person 1 on step 1' }), userId);
    expect(changes.at(-1)?.[0].people[0]).toMatchObject({ userId, role });
  });

  it('shows a parallel step with a Software Developer and a Supporter side by side', () => {
    renderSteps('en', [newFormStep([newFormPerson('dev', 'SOFTWARE_DEVELOPER'), newFormPerson('sam', 'SUPPORTER')])]);
    expect(screen.getByRole('combobox', { name: 'Role of person 1 on step 1' })).toHaveValue('SOFTWARE_DEVELOPER');
    expect(screen.getByRole('combobox', { name: 'Role of person 2 on step 1' })).toHaveValue('SUPPORTER');
  });

  it('reads the roles in Arabic', () => {
    renderSteps('ar');
    const roleSelect = screen.getByRole('combobox', { name: 'Role of person 1 on step 1' });
    expect(within(roleSelect).getByRole('option', { name: 'محرر فيديو' })).toHaveValue('VIDEO_EDITOR');
    expect(within(roleSelect).getByRole('option', { name: 'مصوّر فيديو' })).toHaveValue('VIDEOGRAPHER');
    expect(within(roleSelect).getByRole('option', { name: 'داعم' })).toHaveValue('SUPPORTER');
    expect(within(roleSelect).getByRole('option', { name: 'مدير التسويق' })).toHaveValue('MARKETING_MANAGER');
    expect(within(roleSelect).getByRole('option', { name: 'مطوّر برمجيات' })).toHaveValue('SOFTWARE_DEVELOPER');
  });
});
