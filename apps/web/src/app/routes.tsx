import { Navigate } from 'react-router'
import type { RouteObject } from 'react-router'
import RootLayout from './RootLayout'
import ErrorPage from './ErrorPage'
import NotFoundPage from './NotFoundPage'
import LoginPage from '../features/auth/pages/LoginPage'
import RegisterPage from '../features/auth/pages/RegisterPage'
import LegalPage from '../features/legal/pages/LegalPage'
import { paths } from './paths'

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { path: paths.home, element: <Navigate to={paths.login} replace /> },
      { path: paths.login, element: <LoginPage /> },
      { path: paths.register, element: <RegisterPage /> },
      { path: paths.legalNotice, element: <LegalPage document="legalNotice" /> },
      { path: paths.privacy, element: <LegalPage document="privacy" /> },
      { path: paths.terms, element: <LegalPage document="terms" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
