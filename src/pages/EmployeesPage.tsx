import { useMemo, useState } from 'react';
import { RequireAdmin } from '@/components/layout/RequireAdmin';
import { useIsSuperAdmin } from '@/hooks/useIsSuperAdmin';
import { PageHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Badge';
import { useAsync } from '@/hooks/useAsync';
import { queryKeys } from '@/lib/queryClient';
import { usersService } from '@/services/users';
import { PlatformRole, type Employee } from '@/types/domain';
import { rolesLabel } from '@/utils/roles';
import { humanize } from '@/utils/format';
import { sortByName } from '@/utils/sort';
import { CreateEmployeeModal } from '@/components/admin/employees/CreateEmployeeModal';
import { EditEmployeeModal } from '@/components/admin/employees/EditEmployeeModal';
import { PlatformRoleModal } from '@/components/admin/employees/PlatformRoleModal';
import { AssignClientModal } from '@/components/admin/employees/AssignClientModal';
import { EmployeeStatusAction } from '@/components/admin/employees/EmployeeStatusAction';
import { deactivationBlockReason, employeeActionVisibility } from '@/components/admin/employees/employeeStatus';
import { useAuth } from '@/context/AuthContext';
import { Field, Select } from '@/components/ui/Fields';
import { AppliedFilters, KpiOriginNotice, type AppliedFilter } from '@/components/domain/KpiOrigin';
import { useUrlFilters } from '@/hooks/useDashboardFilters';

const EMPLOYEE_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const;
/** `employee` narrows to one record: the dashboard's "Active employees" tile with an employee selected. */
const EMPLOYEE_FILTER_DEFAULTS = { status: '', employee: '' } as const;

export function EmployeesPage() {
  return (
    <RequireAdmin>
      <EmployeesInner />
    </RequireAdmin>
  );
}

function EmployeesInner() {
  const employees = useAsync(() => usersService.list(), [], { queryKey: queryKeys.employees });
  const superAdmin = useIsSuperAdmin();
  const { user } = useAuth();
  const viewerId = user?.id;
  const allEmployees = employees.data;
  const [filters, setFilters] = useUrlFilters<Record<keyof typeof EMPLOYEE_FILTER_DEFAULTS, string>>(EMPLOYEE_FILTER_DEFAULTS);
  // An account without a status is shown as ACTIVE (the badge below); filter the same way.
  const rows = useMemo(
    () => (allEmployees ?? []).filter((employee) => (!filters.status || (employee.status ?? 'ACTIVE') === filters.status) && (!filters.employee || employee.id === filters.employee)),
    [allEmployees, filters.status, filters.employee],
  );
  const filtersActive = Boolean(filters.status || filters.employee);
  const focusedPerson = filters.employee ? allEmployees?.find((employee) => employee.id === filters.employee) : undefined;
  const focused: AppliedFilter[] = filters.employee
    ? [{ key: 'employee', label: `Employee: ${focusedPerson?.fullName ?? focusedPerson?.email ?? (employees.loading ? '…' : 'not on the staff list')}`, onRemove: () => setFilters({ employee: '' }) }]
    : [];
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  const [assignTarget, setAssignTarget] = useState<Employee | null>(null);
  const [roleTarget, setRoleTarget] = useState<Employee | null>(null);

  const columns = useMemo<Column<Employee>[]>(() => [
    {
      key: 'employee',
      header: 'Employee',
      sortValue: (employee) => employee.fullName ?? employee.email,
      render: (employee) => (
        <div>
          <strong>{employee.fullName ?? employee.email}</strong>
          <p className="muted">{employee.email}</p>
        </div>
      ),
    },
    {
      key: 'platformRole',
      header: 'Platform role',
      sortValue: (employee) => employee.platformRole ?? '',
      render: (employee) => (
        <Badge tone={employee.platformRole === PlatformRole.USER ? 'neutral' : 'accent'}>
          {humanize(employee.platformRole)}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (employee) => (
        <Badge tone={employee.status === 'ACTIVE' ? 'success' : 'warning'}>{humanize(employee.status ?? 'ACTIVE')}</Badge>
      ),
    },
    {
      key: 'clients',
      header: 'Clients',
      render: (employee) => employee.clients.length
        ? (
          <div className="badge-row">
            {sortByName(employee.clients, (client) => client.companyName).map((client) => (
              <Badge key={client.membershipId} tone="neutral">{client.companyName} · {rolesLabel(client)}</Badge>
            ))}
          </div>
        )
        : <span className="muted">None yet</span>,
    },
    {
      key: 'actions',
      header: '',
      className: 'cell-right',
      render: (employee) => {
        const context = { viewerId, viewerIsSuperAdmin: superAdmin, employees: allEmployees ?? [] };
        const visible = employeeActionVisibility(employee, context);
        return (
          <div className="button-row">
            {/* Name and password: hidden from an Agency Admin on a Super Admin account (guide 1.5). */}
            {visible.edit ? <Button variant="secondary" size="sm" onClick={() => setEditTarget(employee)}>Edit</Button> : null}
            <Button variant="secondary" size="sm" onClick={() => setAssignTarget(employee)}>Assign to client</Button>
            {/*
              Assigning platform roles is Super Admin only. It is kept out of the
              edit form entirely — it is a different kind of decision, and the API
              has moved it to its own route.
            */}
            {superAdmin ? (
              <Button variant="ghost" size="sm" onClick={() => setRoleTarget(employee)}>Platform role</Button>
            ) : null}
            {/* Not offered on your own row, nor to an Agency Admin on a Super Admin's row (guide 1.5). */}
            {visible.statusAction ? (
              <EmployeeStatusAction employee={employee} blockedReason={deactivationBlockReason(employee, context)} />
            ) : null}
          </div>
        );
      },
    },
  ], [allEmployees, superAdmin, viewerId]);

  return (
    <>
      <PageHeader
        title="Employees"
        subtitle="Create employee accounts, reset access, deactivate or reactivate them, and assign them to clients."
        action={<Button size="sm" onClick={() => setCreateOpen(true)}>Add employee</Button>}
      />

      <KpiOriginNotice />

      <div className="toolbar card">
        <div className="toolbar__filters">
          <Field label="Status" htmlFor="employee-status-filter">
            <Select id="employee-status-filter" value={filters.status} onChange={(event) => setFilters({ status: event.target.value })}>
              <option value="">All statuses</option>
              {EMPLOYEE_STATUSES.map((status) => <option key={status} value={status}>{humanize(status)}</option>)}
            </Select>
          </Field>
        </div>
      </div>

      <AppliedFilters items={focused} />

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(employee) => employee.id}
        loading={employees.loading}
        error={employees.error}
        onRetry={employees.refetch}
        emptyTitle={filtersActive ? 'No employees match these filters' : 'No employees yet'}
        emptyDescription={filtersActive ? undefined : 'Employees are your team. Add one, then assign them to the clients they work on.'}
        emptyAction={filtersActive
          ? <Button variant="secondary" size="sm" onClick={() => setFilters({ status: '', employee: '' })}>Clear filters</Button>
          : <Button size="sm" onClick={() => setCreateOpen(true)}>Add the first employee</Button>}
        pageSize={20}
        defaultSortKey="employee"
      />

      <CreateEmployeeModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <EditEmployeeModal
        employee={editTarget}
        // The dialog must not be a way round the row's rules: no status field where the row offers none.
        canChangeStatus={editTarget ? employeeActionVisibility(editTarget, { viewerId, viewerIsSuperAdmin: superAdmin, employees: allEmployees ?? [] }).editStatus : false}
        onClose={() => setEditTarget(null)}
      />
      <AssignClientModal employee={assignTarget} onClose={() => setAssignTarget(null)} />
      <PlatformRoleModal employee={roleTarget} onClose={() => setRoleTarget(null)} />
    </>
  );
}
