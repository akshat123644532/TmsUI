import { fetchAll } from "./api";
import { endpoints } from "./api/endpoints";
import { useAuth } from "./auth";
import { isAdminRole, useResource } from "./lib";

export function useModulePermissions(moduleName) {
  const { user } = useAuth();
  const admin = isAdminRole(user?.user_type);
  const { data, loading, error } = useResource(async () => {
    if (!user?.id || admin) return { modules: [], access: [] };
    const [modules, access] = await Promise.all([
      fetchAll(endpoints.modules, "modules"),
      fetchAll(endpoints.userModuleAccessFor(user.id), "access"),
    ]);
    return { modules: modules.rows, access: access.rows };
  }, [user?.id, admin]);
  const module = data?.modules?.find((row) => String(row.name).toLowerCase() === moduleName.toLowerCase());
  const access = data?.access?.find((row) => String(row.module_id) === String(module?.id));

  return {
    loading,
    error,
    canCreate: admin || Number(access?.can_create) === 1,
    canUpdate: admin || Number(access?.can_update) === 1,
    canDelete: admin || Number(access?.can_delete) === 1,
    canApprove: admin || Number(access?.can_approve) === 1,
  };
}
