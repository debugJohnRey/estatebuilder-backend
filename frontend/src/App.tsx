import { Routes, Route, Navigate } from "react-router-dom";
import { ToastProvider } from "./components/Toast";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import Players from "./pages/Players";
import PlayerDetail from "./pages/PlayerDetail";
import Quizzes from "./pages/Quizzes";
import QuestionForm from "./pages/QuestionForm";

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="/" element={<Overview />} />
            <Route path="/players" element={<Players />} />
            <Route path="/players/:id" element={<PlayerDetail />} />
            <Route path="/quizzes" element={<Quizzes />} />
            <Route path="/quizzes/new" element={<QuestionForm />} />
            <Route path="/quizzes/:id/edit" element={<QuestionForm />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
