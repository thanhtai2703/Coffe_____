export default function ProductsLoading() {
  return (
    <section className="section">
      <div className="container">
        <div className="grid">
          {Array.from({ length: 8 }).map((_, index) => (
            <div className="product-card" style={{ minHeight: 320 }} key={index} />
          ))}
        </div>
      </div>
    </section>
  );
}
