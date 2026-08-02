import { sqlClient as sql } from "../client.js";
import { hashPassword } from "../../lib/password.js";
import { id } from "../../lib/id.js";

// Seed an owner and a staff account for admin panel access.
// Passwords are dev-only; change before any real deployment.
const accounts = [
  { email: "owner@rangxay.local", name: "Chu shop", role: "owner", password: "owner12345" },
  { email: "staff@rangxay.local", name: "Nhan vien", role: "staff", password: "staff12345" }
];

for (const account of accounts) {
  const passwordHash = await hashPassword(account.password);
  await sql`
    INSERT INTO users (id, email, name, role, password_hash, email_verified_at)
    VALUES (${id("usr")}, ${account.email}, ${account.name}, ${account.role}, ${passwordHash}, now())
    ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, password_hash = EXCLUDED.password_hash
  `;
  console.log(JSON.stringify({ level: "info", message: "admin user seeded", email: account.email, role: account.role }));
}

await sql.end();
