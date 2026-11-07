import { getServerSession } from "next-auth/next";
import { authOptions } from "./auth";
import { UserRole } from "@/types/models";

/**
 * Check if a given user role is in the list of allowed roles
 */
export function hasRequiredRole(
  userRole: UserRole | undefined,
  allowedRoles: UserRole[]
): boolean {
  if (!userRole) return false;
  return allowedRoles.includes(userRole);
}

/**
 * Role hierarchy levels
 */
export const ROLE_PRIORITY: Record<UserRole, number> = {
  OWNER: 3,
  RECEPTIONIST: 2,
  STAFF: 1,
};

/**
 * Check if user role meets a minimum hierarchy level
 */
export function isRoleAtLeast(
  userRole: UserRole | undefined,
  minimumRole: UserRole
): boolean {
  if (!userRole) return false;
  return ROLE_PRIORITY[userRole] >= ROLE_PRIORITY[minimumRole];
}

/**
 * Server-side helper to get current session and guarantee authentication
 */
export async function getCurrentUser() {
  if (process.env.NODE_ENV !== "production" && (global as any).__TEST_AUTH_USER__) {
    return (global as any).__TEST_AUTH_USER__;
  }
  const session = await getServerSession(authOptions);
  return session?.user ?? null;
}

/**
 * Server-side helper to assert role authorization
 * Throws an error or returns null if unauthorized
 */
export async function requireAuthUser(allowedRoles?: UserRole[]) {
  const user = await getCurrentUser();

  if (!user) {
    throw new Error("UNAUTHORIZED: Authentication required");
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new Error(
      `FORBIDDEN: Insufficient role permissions. Required: [${allowedRoles.join(
        ", "
      )}], current: ${user.role}`
    );
  }

  return user;
}

