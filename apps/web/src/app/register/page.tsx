import Link from "next/link";
import { RegisterForm } from "@/components/features/auth/register-form";

export default function RegisterPage() {
  return (
    <section className="section">
      <div className="narrow">
        <div className="section-head">
          <div>
            <h1 className="page-title">Register</h1>
            <p className="muted">Tao tai khoan ma khong lam mat gio hang guest.</p>
          </div>
        </div>
        <RegisterForm />
        <p className="muted">
          Da co tai khoan? <Link href="/login">Login</Link>
        </p>
      </div>
    </section>
  );
}
