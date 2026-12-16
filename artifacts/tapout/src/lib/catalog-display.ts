const wearableStoreCategories = new Set([
  "menswear",
  "fashion",
  "clothing",
  "apparel",
  "sneakers",
]);

const nonWearableProductCategories = new Set([
  "mugs",
  "books",
  "grocery",
  "groceries",
  "bakery",
  "produce",
  "pantry",
]);

export const isWearableStoreCategory = (category: string) =>
  wearableStoreCategories.has(category.toLowerCase());

export const isWearableProductCategory = (category: string) =>
  !nonWearableProductCategories.has(category.toLowerCase());

export const hasSavedVariantDetails = (
  size?: string | null,
  color?: string | null,
) =>
  Boolean(
    (size && size.toLowerCase() !== "one size") ||
      (color && color.toLowerCase() !== "original"),
  );
