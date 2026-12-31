import { describe, expect, it } from "vitest";

import { factsOf } from "@/lib/findings";
import { ProductOutputSchema } from "@/lib/outputs";

describe("a product without variants", () => {
  it("keeps its own facts and invents no variant", () => {
    const product = ProductOutputSchema.parse({
      availability: "InStock",
      gtin: "5012345678900",
      material: "Porcelain",
      mpn: "MW-1",
      price: { amount: "14.50", formatted: "£14.50" },
      properties: [{ name: "finish", value: "Gloss" }],
      variants: [],
    });

    expect(product.variants).toStrictEqual([]);
    expect(factsOf(product)).toStrictEqual([
      { label: "Price", value: "£14.50" },
      { label: "Delivery", value: "In stock" },
      { label: "MPN", value: "MW-1" },
      { label: "GTIN", value: "5012345678900" },
      { label: "Material", value: "Porcelain" },
      { label: "Finish", value: "Gloss" },
    ]);
  });
});
