import type { AdminUser, UserRole } from "@/types";

export function userRole(user: AdminUser | null | undefined): UserRole {
  return user?.role === "collector" ? "collector" : "admin";
}

export function isCollector(user: AdminUser | null | undefined) {
  return userRole(user) === "collector";
}

export function homePath(user: AdminUser | null | undefined) {
  return isCollector(user) ? "/ogrenciler" : "/";
}

export function canAccessPath(user: AdminUser | null | undefined, pathname: string) {
  if (!user) return false;
  if (!isCollector(user)) return true;
  return pathname === "/ogrenciler" || pathname.startsWith("/ogrenciler/");
}
