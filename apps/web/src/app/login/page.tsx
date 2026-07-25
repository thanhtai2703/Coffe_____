import Link from "next/link";
import { LoginForm } from "@/components/features/auth/login-form";

export default function LoginPage() {
  return (
    <section className="section">
      <div className="narrow">
        <div className="section-head">
          <div>
            <h1 className="page-title">Login</h1>
            <p className="muted">Dang nhap de merge gio guest vao tai khoan.</p>
          </div>
        </div>
        <LoginForm />
        <p className="muted">
          Chua co tai khoan? <Link href="/register">Register</Link>
        </p>
      </div>
    </section>
  );
}
