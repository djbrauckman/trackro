/**
 * usda.mjs
 * Food search against USDA FoodData Central (public domain, CC0), reduced to
 * what the Macros page needs.
 */
const SEARCH_URL = `${process.env.FDC_API_URL || 'https://api.nal.usda.gov'}/fdc/v1/foods/search`;
const GENERIC_TYPES = 'Foundation,SR Legacy';
const NUTRIENT = { protein: 1003, fat: 1004, carbs: 1005, kcal: 1008, kcalAtwaterGeneral: 2047, kcalAtwaterSpecific: 2048 };

export class UsdaError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function search(query, dataType, pageSize) {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({ api_key: process.env.FDC_API_KEY, query, dataType, pageSize: String(pageSize) });
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new UsdaError(`USDA search returned ${response.status}`, response.status);
  return (await response.json()).foods || [];
}

// "GREEK YOGURT, PLAIN" -> "Greek Yogurt, Plain". Branded entries are all caps.
function titleCase(text) {
  if (!text || text !== text.toUpperCase()) return text || '';
  return text.toLowerCase().replace(/(^|[\s,(/&-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

// Calories, protein, carbs and fat per 100 g. Some Foundation foods report
// energy only as Atwater values, and a few report tiny negative carbs.
function per100g(food) {
  const value = (id) => {
    const n = (food.foodNutrients || []).find(x => x.nutrientId === id);
    return n && Number.isFinite(n.value) ? Math.max(0, n.value) : null;
  };
  const protein = value(NUTRIENT.protein) ?? 0;
  const carbs = value(NUTRIENT.carbs) ?? 0;
  const fat = value(NUTRIENT.fat) ?? 0;
  const calories = value(NUTRIENT.kcal) ?? value(NUTRIENT.kcalAtwaterGeneral)
    ?? value(NUTRIENT.kcalAtwaterSpecific) ?? (protein * 4 + carbs * 4 + fat * 9);
  return { calories, protein_g: protein, carbs_g: carbs, fat_g: fat };
}

const scale = (macros, factor, digits) => Object.fromEntries(
  Object.entries(macros).map(([k, v]) => [k, Number((v * factor).toFixed(digits))]),
);

// Packaged foods are entered per label serving; everything else per gram, so
// the Qty field can be the amount in grams.
export function toResult(food) {
  const macros = per100g(food);
  const unit = (food.servingSizeUnit || '').toLowerCase();
  const servingGrams = food.dataType === 'Branded' && food.servingSize > 0 && ['g', 'grm', 'ml', 'mlt'].includes(unit)
    ? food.servingSize : null;
  const base = {
    id: food.fdcId,
    name: titleCase(food.description),
    brand: titleCase(food.brandName || food.brandOwner || ''),
  };
  if (servingGrams) {
    const household = food.householdServingFullText ? `${food.householdServingFullText.toLowerCase()}, ` : '';
    return { ...base, basis: 'serving', serving: `${household}${servingGrams} ${unit.startsWith('m') ? 'ml' : 'g'}`, per: scale(macros, servingGrams / 100, 1) };
  }
  return { ...base, basis: 'gram', per: scale(macros, 1 / 100, 3) };
}

// Generic foods first (cleaner names), then packaged ones.
export async function searchFoods(query) {
  const [generic, branded] = await Promise.all([search(query, GENERIC_TYPES, 6), search(query, 'Branded', 10)]);
  return [...generic, ...branded].map(toResult);
}
