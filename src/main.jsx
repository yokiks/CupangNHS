import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
  Route,
} from 'react-router-dom'
import App from './App.jsx'
import ProtectedRoute from './components/ProtectedRoute'
import PublicOnlyRoute from './components/PublicOnlyRoute'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { DialogProvider } from './components/FormDialog'
import './index.css'

// Keep the public shell small and load feature-heavy pages only when visited.
// Dashboard and student-profile views include the largest concern-management
// workspaces, so lazy loading them improves the first page load substantially.
const Home = lazy(() => import('./pages/Home'))
const About = lazy(() => import('./pages/About'))
const Concerns = lazy(() => import('./pages/Concerns'))
const Login = lazy(() => import('./pages/Login'))
const Register = lazy(() => import('./pages/Register'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const StudentProfile = lazy(() => import('./pages/StudentProfile'))
const Revalidation = lazy(() => import('./pages/Revalidation'))
const SchoolYears = lazy(() => import('./pages/SchoolYears'))

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<App />}>
      <Route index element={<Home />} />
      <Route path="about" element={<About />} />
      <Route path="concerns" element={<Concerns />} />
      <Route
        path="login"
        element={
          <PublicOnlyRoute>
            <Login />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="register"
        element={
          <PublicOnlyRoute>
            <Register />
          </PublicOnlyRoute>
        }
      />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route
        path="dashboard"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="revalidation"
        element={
          <ProtectedRoute>
            <Revalidation />
          </ProtectedRoute>
        }
      />
      <Route
        path="school-years"
        element={
          <ProtectedRoute>
            <SchoolYears />
          </ProtectedRoute>
        }
      />
      <Route
        path="admin"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="dashboard/student/:id"
        element={
          <ProtectedRoute>
            <StudentProfile />
          </ProtectedRoute>
        }
      />
      <Route
        path="admin/student/:id"
        element={
          <ProtectedRoute>
            <StudentProfile />
          </ProtectedRoute>
        }
      />
    </Route>
  ),
  {
    future: {
      v7_startTransition: true,
      v7_relativeSplatPath: true,
    },
  }
)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <ToastProvider>
        <DialogProvider>
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-primary-700">Loading Cupang System…</div>}>
          <RouterProvider router={router} />
        </Suspense>
        </DialogProvider>
      </ToastProvider>
    </AuthProvider>
  </React.StrictMode>,
)

