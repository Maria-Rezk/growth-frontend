import { useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { isPlatformAdmin, type AppNotification } from '@/types/domain';
import { getActiveRoles, hasPermission } from '@/utils/permissions';
import { notificationLink } from './notificationMeta';

/**
 * `notificationLink`, answered for the signed-in person on the notification's
 * own client — which may not be the active one. A Client Reviewer is not sent
 * to a task page that would bounce them Home, an Account Manager's "report
 * ready" opens the report, a Client Owner's opens Reports.
 */
export function useNotificationLink(): (notification: AppNotification) => string | null {
  const { user } = useAuth();
  const { memberships, activeCompanyId } = useCompany();
  const { modeOf } = useWorkspaces();
  const admin = isPlatformAdmin(user?.platformRole);

  return useCallback(
    (notification: AppNotification) => {
      const companyId = notification.companyId ?? activeCompanyId;
      const roles = getActiveRoles(memberships, companyId ?? null);
      return notificationLink(notification, {
        mode: modeOf(companyId),
        can: (permission) => admin || hasPermission(roles, permission),
      });
    },
    [activeCompanyId, admin, memberships, modeOf],
  );
}
