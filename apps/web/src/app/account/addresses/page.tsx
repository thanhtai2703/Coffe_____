import { AddressesClient } from "@/components/features/account/addresses-client";

export default function AddressesPage() {
  return (
    <section className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h1 className="page-title">Addresses</h1>
            <p className="muted">Dia chi dung cho checkout o cac phase sau.</p>
          </div>
        </div>
        <AddressesClient />
      </div>
    </section>
  );
}
