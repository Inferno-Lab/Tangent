import type { LoginController } from './useLogin';
import { useLogin } from './useLogin';
import { LoginView } from './login.view';

/** The sign-in page for the admin and the console. The controller says where credentials and codes are checked. */
export function LoginPage({ controller }: { controller: LoginController }) {
  return <LoginView v={useLogin(controller)} />;
}
export type { LoginController };
