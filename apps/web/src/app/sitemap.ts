import type { MetadataRoute } from "next";
import { api } from "@/lib/api-client";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await api.getProducts({ pageSize: 48 });
  return [
    {
      url: "https://rangxay.local",
      lastModified: new Date()
    },
    ...products.items.map((product) => ({
      url: `https://rangxay.local/products/${product.slug}`,
      lastModified: new Date()
    }))
  ];
}
