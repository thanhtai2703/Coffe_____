import { sqlClient as sql } from "../client.js";

await sql`
  TRUNCATE
    collection_products,
    collections,
    product_images,
    batch_allocations,
    batches,
    variant_option_values,
    variants,
    product_option_values,
    product_options,
    products
  CASCADE
`;

const images = {
  cauDat:
    "https://images.unsplash.com/photo-1442512595331-e89e73853f31?auto=format&fit=crop&w=1200&q=85",
  robusta:
    "https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=1200&q=85",
  blend:
    "https://images.unsplash.com/photo-1497935586351-b67a49e012bf?auto=format&fit=crop&w=1200&q=85",
  draft:
    "https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=1200&q=85",
  archived:
    "https://images.unsplash.com/photo-1511537190424-bbbab87ac5eb?auto=format&fit=crop&w=1200&q=85",
  noBatch:
    "https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=85"
};

await product({
  id: "prd_cau_dat_honey",
  slug: "cau-dat-honey",
  name: "Cau Dat Honey",
  description:
    "Lo honey tu Cau Dat voi vi mat ong, cam vang va hau vi hanh nhan. Rang theo lo nho de giu do tuoi.",
  status: "active",
  origin: "Cau Dat, Lam Dong",
  process: "honey",
  roastLevel: "medium",
  variety: "Typica",
  altitudeM: 1550,
  tastingNotes: ["mat ong", "cam vang", "hanh nhan"],
  seoTitle: "Cau Dat Honey rang moi theo lo",
  seoDescription: "Ca phe Cau Dat Honey rang theo lo, co ngay rang ro rang va tuy chon xay theo cach pha."
});
await options("prd_cau_dat_honey", [
  ["opt_cdh_weight", "Khoi luong", ["250g", "500g", "1kg"]],
  ["opt_cdh_grind", "Do xay", ["Nguyen hat", "Phin", "Espresso"]]
]);
await variants("prd_cau_dat_honey", [
  ["var_cdh_250_whole", "CDH-250-WH", 180000, 250, ["pov_opt_cdh_weight_250g", "pov_opt_cdh_grind_nguyen-hat"]],
  ["var_cdh_250_phin", "CDH-250-PH", 180000, 250, ["pov_opt_cdh_weight_250g", "pov_opt_cdh_grind_phin"]],
  ["var_cdh_250_espresso", "CDH-250-ES", 185000, 250, ["pov_opt_cdh_weight_250g", "pov_opt_cdh_grind_espresso"]],
  ["var_cdh_500_whole", "CDH-500-WH", 340000, 500, ["pov_opt_cdh_weight_500g", "pov_opt_cdh_grind_nguyen-hat"]],
  ["var_cdh_500_phin", "CDH-500-PH", 340000, 500, ["pov_opt_cdh_weight_500g", "pov_opt_cdh_grind_phin"]],
  ["var_cdh_500_espresso", "CDH-500-ES", 350000, 500, ["pov_opt_cdh_weight_500g", "pov_opt_cdh_grind_espresso"]],
  ["var_cdh_1kg_whole", "CDH-1K-WH", 640000, 1000, ["pov_opt_cdh_weight_1kg", "pov_opt_cdh_grind_nguyen-hat"]]
]);
await batch("bat_cdh_roasted", "B2026-W30-CAUDAT", "prd_cau_dat_honey", "2026-07-21", "2026-09-21", "roasted");
await batch("bat_cdh_preorder", "B2026-W31-CAUDAT", "prd_cau_dat_honey", "2026-07-30", "2026-09-30", "planned");
await allocations("bat_cdh_roasted", [
  ["var_cdh_250_whole", 12],
  ["var_cdh_250_phin", 8],
  ["var_cdh_250_espresso", 4],
  ["var_cdh_500_whole", 10],
  ["var_cdh_500_phin", 6],
  ["var_cdh_500_espresso", 3],
  ["var_cdh_1kg_whole", 2]
]);
await allocations("bat_cdh_preorder", [
  ["var_cdh_250_whole", 20],
  ["var_cdh_250_phin", 14],
  ["var_cdh_250_espresso", 8],
  ["var_cdh_500_whole", 14],
  ["var_cdh_500_phin", 10],
  ["var_cdh_500_espresso", 6],
  ["var_cdh_1kg_whole", 4]
]);
await image("img_cdh", "prd_cau_dat_honey", images.cauDat, "Hat ca phe Cau Dat Honey trong muong go");

await product({
  id: "prd_robusta_dak_lak",
  slug: "robusta-dak-lak",
  name: "Robusta Dak Lak",
  description: "Robusta Dak Lak rang dam vua, than day, hop phin sua da moi ngay.",
  status: "active",
  origin: "Cu M'gar, Dak Lak",
  process: "natural",
  roastLevel: "medium_dark",
  variety: "Robusta TR4",
  altitudeM: 700,
  tastingNotes: ["cacao", "duong nau", "hat de"],
  seoTitle: "Robusta Dak Lak rang theo lo",
  seoDescription: "Robusta Dak Lak rang moi, hop pha phin va espresso sua."
});
await options("prd_robusta_dak_lak", [["opt_rdl_weight", "Khoi luong", ["250g", "500g", "1kg"]]]);
await variants("prd_robusta_dak_lak", [
  ["var_rdl_250", "RDL-250", 95000, 250, ["pov_opt_rdl_weight_250g"]],
  ["var_rdl_500", "RDL-500", 180000, 500, ["pov_opt_rdl_weight_500g"]],
  ["var_rdl_1kg", "RDL-1K", 340000, 1000, ["pov_opt_rdl_weight_1kg"]]
]);
await batch("bat_rdl_roasted", "B2026-W30-DAKLAK", "prd_robusta_dak_lak", "2026-07-20", "2026-09-20", "roasted");
await allocations("bat_rdl_roasted", [
  ["var_rdl_250", 20],
  ["var_rdl_500", 16],
  ["var_rdl_1kg", 8]
]);
await image("img_rdl", "prd_robusta_dak_lak", images.robusta, "Ca phe Robusta Dak Lak vua rang");

await product({
  id: "prd_blend_sang",
  slug: "blend-sang",
  name: "Blend Sang",
  description: "Blend de pha buoi sang: vi chocolate, trai cay kho va do ngot ro.",
  status: "active",
  origin: "Lam Dong + Dak Lak",
  process: "washed",
  roastLevel: "light",
  variety: "Arabica + Robusta",
  altitudeM: 1200,
  tastingNotes: ["chocolate", "trai cay kho", "caramel"],
  seoTitle: "Blend Sang rang moi",
  seoDescription: "Blend Sang rang light-medium, de uong moi ngay voi ngay rang minh bach."
});
await options("prd_blend_sang", [
  ["opt_bs_weight", "Khoi luong", ["250g", "500g"]],
  ["opt_bs_grind", "Do xay", ["Nguyen hat", "Phin"]]
]);
await variants("prd_blend_sang", [
  ["var_bs_250_whole", "BS-250-WH", 145000, 250, ["pov_opt_bs_weight_250g", "pov_opt_bs_grind_nguyen-hat"]],
  ["var_bs_250_phin", "BS-250-PH", 145000, 250, ["pov_opt_bs_weight_250g", "pov_opt_bs_grind_phin"]],
  ["var_bs_500_whole", "BS-500-WH", 270000, 500, ["pov_opt_bs_weight_500g", "pov_opt_bs_grind_nguyen-hat"]],
  ["var_bs_500_phin", "BS-500-PH", 270000, 500, ["pov_opt_bs_weight_500g", "pov_opt_bs_grind_phin"]]
]);
await batch("bat_bs_roasted", "B2026-W30-BLENDSANG", "prd_blend_sang", "2026-07-22", "2026-09-22", "roasted");
await allocations("bat_bs_roasted", [
  ["var_bs_250_whole", 7],
  ["var_bs_250_phin", 0],
  ["var_bs_500_whole", 5],
  ["var_bs_500_phin", 3]
]);
await image("img_bs", "prd_blend_sang", images.blend, "Blend Sang trong ly ca phe den");

await product({
  id: "prd_draft",
  slug: "ethiopia-draft",
  name: "Ethiopia Draft",
  description: "San pham dang nhap lieu, khong hien tren storefront.",
  status: "draft",
  origin: "Yirgacheffe, Ethiopia",
  process: "washed",
  roastLevel: "light",
  variety: "Heirloom",
  altitudeM: 1900,
  tastingNotes: ["hoa trang", "chanh", "tra den"]
});
await simpleVariant("prd_draft", "opt_draft_weight", "var_draft_250", "DRAFT-250", 220000);
await image("img_draft", "prd_draft", images.draft, "San pham draft");

await product({
  id: "prd_archived",
  slug: "sumatra-archived",
  name: "Sumatra Archived",
  description: "San pham da ngung ban.",
  status: "archived",
  origin: "Sumatra, Indonesia",
  process: "natural",
  roastLevel: "dark",
  variety: "Catimor",
  altitudeM: 1300,
  tastingNotes: ["thuoc la", "gia vi", "mat mia"]
});
await simpleVariant("prd_archived", "opt_archived_weight", "var_archived_250", "ARCH-250", 160000);
await image("img_archived", "prd_archived", images.archived, "San pham archived");

await product({
  id: "prd_no_batch",
  slug: "kenya-aa-coming-soon",
  name: "Kenya AA Coming Soon",
  description: "Lo Kenya AA dang cho lich rang, co variant nhung chua mo ban theo batch.",
  status: "active",
  origin: "Nyeri, Kenya",
  process: "washed",
  roastLevel: "light",
  variety: "SL28",
  altitudeM: 1800,
  tastingNotes: ["blackcurrant", "cam chanh", "duong mia"]
});
await simpleVariant("prd_no_batch", "opt_no_batch_weight", "var_no_batch_250", "KENYA-250", 240000);
await image("img_no_batch", "prd_no_batch", images.noBatch, "Hat Kenya AA chua mo ban");

await collection("col_all", "all", "Tat ca ca phe", "Toan bo san pham dang ban", null, 0);
await collection("col_light", "light-roast", "Rang sang", "Smart collection cho roast_level=light", { roast_level: "light" }, 1);
await collection("col_empty", "empty", "Bo suu tap rong", "Dung de test trang collection khong co san pham", null, 2);
for (const [productId, position] of [
  ["prd_cau_dat_honey", 0],
  ["prd_robusta_dak_lak", 1],
  ["prd_blend_sang", 2],
  ["prd_no_batch", 3]
] as const) {
  await sql`
    INSERT INTO collection_products (collection_id, product_id, position)
    VALUES ('col_all', ${productId}, ${position})
  `;
}

console.log(JSON.stringify({ level: "info", message: "catalog seed complete" }));
await sql.end();

async function product(input: {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: string;
  origin: string;
  process: string;
  roastLevel: string;
  variety: string;
  altitudeM: number;
  tastingNotes: string[];
  seoTitle?: string;
  seoDescription?: string;
}) {
  await sql`
    INSERT INTO products (
      id,
      slug,
      name,
      description,
      status,
      origin,
      process,
      roast_level,
      variety,
      altitude_m,
      tasting_notes,
      seo_title,
      seo_description
    )
    VALUES (
      ${input.id},
      ${input.slug},
      ${input.name},
      ${input.description},
      ${input.status},
      ${input.origin},
      ${input.process},
      ${input.roastLevel},
      ${input.variety},
      ${input.altitudeM},
      ${input.tastingNotes},
      ${input.seoTitle ?? null},
      ${input.seoDescription ?? null}
    )
  `;
}

async function options(productId: string, input: Array<[id: string, name: string, values: string[]]>) {
  for (const [optionIndex, [id, name, values]] of input.entries()) {
    await sql`
      INSERT INTO product_options (id, product_id, name, position)
      VALUES (${id}, ${productId}, ${name}, ${optionIndex})
    `;
    for (const [valueIndex, value] of values.entries()) {
      await sql`
        INSERT INTO product_option_values (id, option_id, value, position)
        VALUES (${`pov_${id}_${slugify(value)}`}, ${id}, ${value}, ${valueIndex})
      `;
    }
  }
}

async function variants(
  productId: string,
  input: Array<[id: string, sku: string, priceVnd: number, weightGram: number, optionValueIds: string[]]>
) {
  for (const [index, [id, sku, priceVnd, weightGram, optionValueIds]] of input.entries()) {
    await sql`
      INSERT INTO variants (id, product_id, sku, price_vnd, weight_gram, position, is_active)
      VALUES (${id}, ${productId}, ${sku}, ${priceVnd}, ${weightGram}, ${index}, true)
    `;
    for (const optionValueId of optionValueIds) {
      await sql`
        INSERT INTO variant_option_values (variant_id, option_value_id)
        VALUES (${id}, ${optionValueId})
      `;
    }
  }
}

async function simpleVariant(
  productId: string,
  optionId: string,
  variantId: string,
  sku: string,
  priceVnd: number
) {
  await options(productId, [[optionId, "Khoi luong", ["250g"]]]);
  await variants(productId, [[variantId, sku, priceVnd, 250, [`pov_${optionId}_250g`]]]);
}

async function batch(
  id: string,
  code: string,
  productId: string,
  roastDate: string,
  bestBefore: string,
  status: string
) {
  await sql`
    INSERT INTO batches (id, code, product_id, roast_date, best_before, status)
    VALUES (${id}, ${code}, ${productId}, ${roastDate}, ${bestBefore}, ${status})
  `;
}

async function allocations(batchId: string, input: Array<[variantId: string, quantity: number]>) {
  for (const [index, [variantId, quantity]] of input.entries()) {
    await sql`
      INSERT INTO batch_allocations (id, batch_id, variant_id, quantity)
      VALUES (${`ba_${batchId}_${index}`}, ${batchId}, ${variantId}, ${quantity})
    `;
  }
}

async function image(id: string, productId: string, url: string, alt: string) {
  await sql`
    INSERT INTO product_images (id, product_id, url, alt, width, height, position)
    VALUES (${id}, ${productId}, ${url}, ${alt}, 1200, 800, 0)
  `;
}

async function collection(
  id: string,
  slug: string,
  name: string,
  description: string,
  rule: Record<string, string> | null,
  position: number
) {
  await sql`
    INSERT INTO collections (id, slug, name, description, rule, position)
    VALUES (${id}, ${slug}, ${name}, ${description}, ${rule ? sql.json(rule) : null}, ${position})
  `;
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
