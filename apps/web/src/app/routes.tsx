import { Navigate } from 'react-router'
import type { RouteObject } from 'react-router'
import RootLayout from './RootLayout'
import AppShell from './AppShell'
import RequireAuth from './RequireAuth'
import ErrorPage from './ErrorPage'
import NotFoundPage from './NotFoundPage'
import LoginPage from '../features/auth/pages/LoginPage'
import RegisterPage from '../features/auth/pages/RegisterPage'
import VerifyEmailPage from '../features/auth/pages/VerifyEmailPage'
import AuthCallbackPage from '../features/auth/pages/AuthCallbackPage'
import LegalPage from '../features/legal/pages/LegalPage'
import WorkflowsPage from '../features/workflows/pages/WorkflowsPage'
import RunsPage from '../features/workflows/pages/RunsPage'
import ImportPage from '../features/workflows/pages/ImportPage'
import ServicesPage from '../features/services/pages/ServicesPage'
import SettingsPage from '../features/auth/pages/SettingsPage'
import { paths } from './paths'

const loadBuilder = () => import('../features/builder/pages/BuilderPage').then((module) => ({ Component: module.default }))

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { path: paths.home, element: <Navigate to={paths.login} replace /> },
      { path: paths.login, element: <LoginPage /> },
      { path: paths.register, element: <RegisterPage /> },
      { path: paths.verifyEmail, element: <VerifyEmailPage /> },
      { path: paths.authCallback, element: <AuthCallbackPage /> },
      { path: paths.legalNotice, element: <LegalPage document="legalNotice" /> },
      { path: paths.privacy, element: <LegalPage document="privacy" /> },
      { path: paths.terms, element: <LegalPage document="terms" /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: paths.workflows, element: <WorkflowsPage /> },
              { path: paths.workflowRuns(':workflowId'), element: <RunsPage /> },
              { path: paths.workflowImport, element: <ImportPage /> },
              { path: paths.services, element: <ServicesPage /> },
              { path: paths.settings, element: <SettingsPage /> },
            ],
          },
          { path: paths.workflowNew, lazy: loadBuilder },
          { path: paths.workflowEdit(':workflowId'), lazy: loadBuilder },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
