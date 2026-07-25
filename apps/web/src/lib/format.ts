export function formatVnd(value: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0
  }).format(value);
}

export function statusLabel(status: "in_stock" | "low" | "preorder" | "sold_out") {
  if (status === "in_stock") return "Dang co hang";
  if (status === "low") return "Sap het hang";
  if (status === "preorder") return "Pre-order";
  return "Het hang";
}
