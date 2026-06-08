import { Navigate, Outlet } from "react-router-dom";
import { auth } from "../lib/api";

export default function ProtectedRoute() {
  return auth.isLoggedIn ? <Outlet /> : <Navigate to="/login" replace />;
}
