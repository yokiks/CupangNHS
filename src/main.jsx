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
import { LiveUpdatesProvider } from './context/LiveUpdatesContext'
import { ToastProvider } from './context/ToastContext'
import { DialogProvider } from './components/FormDialog'
import { FileViewerProvider } from './components/FileViewer'
import { listenForPreloadErrors, withStaleBuildReload } from './lib/staleBuild'
import './index.css'

// A tab opened before a deploy asks for chunks that no longer exist.
// Reload once so it picks up the new build instead of going blank.
listenForPreloadErrors()
const page = (load) => lazy(withStaleBuildReload(load))

// Keep the public shell small and load feature-heavy pages only when visited.
// Dashboard and student-profile views include the largest concern-management
// workspaces, so lazy loading them improves the first page load substantially.
const Home = page(() => import('./pages/Home'))
const About = page(() => import('./pages/About'))
const Concerns = page(() => import('./pages/Concerns'))
const Login = page(() => import('./pages/Login'))
const Register = page(() => import('./pages/Register'))
const ForgotPassword = page(() => import('./pages/ForgotPassword'))
const ResetPassword = page(() => import('./pages/ResetPassword'))
const Dashboard = page(() => import('./pages/Dashboard'))
const StudentProfile = page(() => import('./pages/StudentProfile'))
const Revalidation = page(() => import('./pages/Revalidation'))
const SchoolYears = page(() => import('./pages/SchoolYears'))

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
      <LiveUpdatesProvider>
      <ToastProvider>
        <DialogProvider>
        <FileViewerProvider>
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm font-semibold text-primary-700">Loading Cupang System…</div>}>
          <RouterProvider router={router} />
        </Suspense>
        </FileViewerProvider>
        </DialogProvider>
      </ToastProvider>
      </LiveUpdatesProvider>
    </AuthProvider>
  </React.StrictMode>,
)

