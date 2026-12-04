import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { canAccessPath, homePath } from "@/lib/access";

export function ProtectedRoute() {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (!canAccessPath(user, location.pathname)) {
    return <Navigate to={homePath(user)} replace />;
  }

  return <Outlet />;
}
