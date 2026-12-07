import cofid from "../data/cofid-2021.json";
import { standardMeasures, type FoodDefinition, type FoodMeasure } from "./food-catalogue-model";
import { foodSearchWords, foodWordScore } from "./search-match";

const sourceUrl = "https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid";

function named(id: string, label: string, unit: FoodMeasure["unit"], baseAmount: number, estimated = true): FoodMeasure {
  return { id, label, unit, baseAmount, defaultAmount: 1, estimated };
}

/** Formats technical CoFID catalogue names into everyday readable food names. */
export function formatCofidDisplayName(rawName: string): string {
  const trimmed = rawName.trim();
  const friedNoFat = /^Eggs,\s*chicken,\s*whole,\s*fried,\s*without fat$/i.exec(trimmed);
  if (friedNoFat) return "Whole eggs, fried (no fat)";
  const friedIn = /^Eggs,\s*chicken,\s*whole,\s*fried in (.+)$/i.exec(trimmed);
  if (friedIn) return `Whole eggs, fried (${friedIn[1].trim()})`;
  const scrambledNoMilk = /^Eggs,\s*chicken,\s*whole,\s*scrambled,\s*without milk$/i.exec(trimmed);
  if (scrambledNoMilk) return "Whole eggs, scrambled (no milk)";
  const wholeEgg = /^Eggs,\s*chicken,\s*whole,\s*(.+)$/i.exec(trimmed);
  if (wholeEgg) return `Whole eggs, ${wholeEgg[1].trim()}`;
  const eggWhite = /^Eggs,\s*chicken,\s*white,\s*(.+)$/i.exec(trimmed);
  if (eggWhite) return `Egg whites, ${eggWhite[1].trim()}`;
  const eggYolk = /^Eggs,\s*chicken,\s*yolk,\s*(.+)$/i.exec(trimmed);
  if (eggYolk) return `Egg yolk, ${eggYolk[1].trim()}`;
  const genericChickenEgg = /^Eggs,\s*chicken,\s*(.+)$/i.exec(trimmed);
  if (genericChickenEgg) return `Eggs, ${genericChickenEgg[1].trim()}`;

  if (/^Bananas,\s*flesh only$/i.test(trimmed)) return "Banana, raw";
  if (/^Apples,\s*eating,\s*raw,\s*flesh and skin$/i.test(trimmed)) return "Eating apple, raw";
  if (/^Chicken,\s*breast,\s*grilled without skin,\s*meat only$/i.test(trimmed)) return "Chicken breast, skinless, grilled";
  if (/^Chicken,\s*breast,\s*raw,\s*meat only$/i.test(trimmed)) return "Chicken breast, skinless, raw";
  if (/^Chicken,\s*breast,\s*casseroled,\s*meat only$/i.test(trimmed)) return "Chicken breast, skinless, casseroled";
  const chickenBreast = /^Chicken,\s*breast,\s*(.+)$/i.exec(trimmed);
  if (chickenBreast) return `Chicken breast, ${chickenBreast[1].trim()}`;

  return trimmed;
}

function addCofidPortions(rawName: string, portions: FoodMeasure[]): string | undefined {
  const name = rawName.toLowerCase();
  if (/^eggs, chicken, whole,/.test(name) && !/\bdried\b|\bpowder\b/.test(name)) {
    portions.unshift(
      named("egg-large", "1 large egg (~60 g edible, est.)", "item", 60),
      named("egg-medium", "1 medium egg (~50 g edible, est.)", "item", 50),
      named("egg-small", "1 small egg (~45 g edible, est.)", "item", 45),
    );
    return "egg-large";
  }
  if (/^eggs, chicken, white,/.test(name) && !/\bdried\b|\bpowder\b/.test(name)) {
    portions.unshift(named("egg-white", "1 large egg white (~35 g est.)", "item", 35));
    return "egg-white";
  }
  if (/^eggs, chicken, yolk,/.test(name) && !/\bdried\b|\bpowder\b/.test(name)) {
    portions.unshift(named("egg-yolk", "1 large egg yolk (~20 g est.)", "item", 20));
    return "egg-yolk";
  }
  if (/^bread,/.test(name)) {
    if (/\bpitta\b/.test(name)) {
      portions.unshift(named("pitta", "1 pitta (~60 g est.)", "piece", 60));
      return "pitta";
    }
    if (/\bnaan\b/.test(name)) {
      portions.unshift(named("naan", "1 naan (~130 g est.)", "piece", 130));
      return "naan";
    }
    portions.unshift(
      named("slice", "1 medium slice (~38 g est.)", "slice", 38),
      named("slice-thick", "1 thick slice (~48 g est.)", "slice", 48),
    );
    return "slice";
  }
  if (/^bagels?\b/.test(name)) {
    portions.unshift(named("bagel", "1 bagel (~85 g est.)", "item", 85));
    return "bagel";
  }
  if (/^crumpets?\b/.test(name)) {
    portions.unshift(named("crumpet", "1 crumpet (~50 g est.)", "item", 50));
    return "crumpet";
  }
  if (/^tortilla,/.test(name) && !/chips/.test(name)) {
    portions.unshift(named("wrap", "1 tortilla wrap (~60 g est.)", "item", 60));
    return "wrap";
  }
  if (/^chicken, breast\b/.test(name) && !/\bdried\b/.test(name)) {
    portions.unshift(
      named("fillet-med", "1 medium breast fillet (~140 g est.)", "piece", 140),
      named("fillet-large", "1 large breast fillet (~180 g est.)", "piece", 180),
    );
    return undefined;
  }
  if (/^chicken, (?:thigh|dark meat)/.test(name)) {
    portions.unshift(named("thigh", "1 thigh (~90 g est.)", "piece", 90));
    return undefined;
  }
  if (/^chicken, drumstick/.test(name)) {
    portions.unshift(named("drumstick", "1 drumstick (~75 g est.)", "piece", 75));
    return undefined;
  }
  if (/^(?:salmon|cod|haddock|mackerel|sea bass|trout),/.test(name) && !/\b(?:tinned|canned|smoked|pate|roe)\b/.test(name)) {
    portions.unshift(named("fillet", "1 fillet (~125 g est.)", "piece", 125));
    return undefined;
  }
  if (/^bacon rashers\b/.test(name)) {
    portions.unshift(named("rasher", "1 rasher (~25 g est.)", "piece", 25));
    return "rasher";
  }
  if (/^sausages?\b/.test(name)) {
    portions.unshift(named("sausage", "1 sausage (~50 g est.)", "piece", 50));
    return "sausage";
  }
  if (/^bananas?,/.test(name) && !/\b(?:dried|chips)\b/.test(name)) {
    portions.unshift(
      named("banana", "1 medium banana (~118 g peeled, est.)", "item", 118),
      named("banana-small", "1 small banana (~90 g peeled, est.)", "item", 90),
      named("banana-large", "1 large banana (~135 g peeled, est.)", "item", 135),
    );
    return "banana";
  }
  if (/^apples?, eating/.test(name) && !/\b(?:dried)\b/.test(name)) {
    portions.unshift(named("apple", "1 medium apple (~150 g edible, est.)", "item", 150));
    return "apple";
  }
  if (/^oranges?,/.test(name) && !/\b(?:juice|peel|marmalade)\b/.test(name)) {
    portions.unshift(named("orange", "1 medium orange (~160 g edible, est.)", "item", 160));
    return "orange";
  }
  if (/^(?:satsumas|clementines|tangerines|mandarins),/.test(name)) {
    portions.unshift(named("clementine", "1 fruit (~70 g edible, est.)", "item", 70));
    return "clementine";
  }
  if (/^pears?,/.test(name) && !/\b(?:dried|canned|stewed)\b/.test(name)) {
    portions.unshift(named("pear", "1 medium pear (~170 g edible, est.)", "item", 170));
    return "pear";
  }
  if (/^kiwi fruit/.test(name)) {
    portions.unshift(named("kiwi", "1 kiwi (~75 g edible, est.)", "item", 75));
    return "kiwi";
  }
  if (/^avocado,/.test(name) && !/\bweighed with skin\b/.test(name)) {
    portions.unshift(
      named("avocado-half", "Half avocado (~75 g flesh, est.)", "serving", 75),
      named("avocado-whole", "Whole avocado (~150 g flesh, est.)", "item", 150),
    );
    return "avocado-half";
  }
  if (/^potatoes?,/.test(name) && !/\b(?:crisps|chips|fries|waffles)\b/.test(name)) {
    portions.unshift(named("potato", "1 medium potato (~180 g est.)", "item", 180));
    return undefined;
  }
  if (/^tomatoes?, (?:standard|beef|vine|plum)/.test(name)) {
    portions.unshift(named("tomato", "1 medium tomato (~85 g est.)", "item", 85));
    return "tomato";
  }
  if (/^tomatoes?, cherry/.test(name)) {
    portions.unshift(named("cherry-tomato", "1 cherry tomato (~17 g est.)", "item", 17));
    return undefined;
  }
  if (/^porridge oats\b/.test(name) && !/\bcooked|made up\b/.test(name)) {
    portions.unshift(
      named("oats-serving", "1 serving (~45 g dry, est.)", "serving", 45),
      named("oats-tbsp", "1 tbsp (~10 g est.)", "tbsp", 10),
    );
    return undefined;
  }
  if (/^rice,/.test(name)) {
    if (/\bboiled\b/.test(name)) {
      portions.unshift(named("rice-serving", "1 serving (~150 g cooked, est.)", "serving", 150));
    } else if (/\braw\b/.test(name)) {
      portions.unshift(named("rice-dry", "1 serving (~75 g dry, est.)", "serving", 75));
    }
    return undefined;
  }
  if (/^yogurt,/.test(name)) {
    portions.unshift(
      named("pot", "1 pot / serving (~150 g est.)", "serving", 150),
      named("tbsp", "1 tbsp (~15 g est.)", "tbsp", 15),
    );
    return undefined;
  }
  if (/^cheese, cheddar\b/.test(name)) {
    portions.unshift(named("matchbox", "1 matchbox portion (~30 g est.)", "piece", 30));
    return undefined;
  }
  if (/^(?:butter|peanut butter|almond butter|honey|jam|marmalade|mayonnaise|hummus|olive oil),/.test(name)) {
    portions.unshift(
      named("tbsp", "1 tbsp (~15 g est.)", "tbsp", 15),
      named("tsp", "1 tsp (~5 g est.)", "tsp", 5),
    );
    return undefined;
  }
  if (/^(?:almonds|walnuts|cashew nuts|peanuts|mixed nuts),/.test(name)) {
    portions.unshift(named("handful", "1 small handful (~30 g est.)", "serving", 30));
    return undefined;
  }
  return undefined;
}

export function cofidFood(row: typeof cofid[number]): FoodDefinition {
  const name = row.name.toLowerCase();
  const displayName = formatCofidDisplayName(row.name);
  const alcoholic = row.group.startsWith("Q"); // CoFID alcohol is per 100 ml; other foods are per 100 g.
  const drink = alcoholic || (row.group.startsWith("P") || /^milk,|^water,/.test(name)) && !/powder|granules|dry|dried|leaves|beans|condensed/.test(name);
  const basisUnit = alcoholic ? "ml" : "g";
  const portions = standardMeasures(basisUnit);
  let defaultPortionId = basisUnit as string;
  if (drink && basisUnit === "g") {
    // CoFID's measured specific gravity takes precedence. Explicit approximate density otherwise.
    const density = row.density && row.density > .5 && row.density < 2 ? row.density : /^milk,/.test(name) ? 1.03 : 1;
    const approximate = !(row.density && row.density > .5 && row.density < 2);
    portions.push(...standardMeasures("ml").map((p) => ({ ...p, baseAmount: p.baseAmount * density, estimated: approximate, label: p.label + (approximate ? " (estimated)" : "") })));
    defaultPortionId = "cup";
  } else if (alcoholic) defaultPortionId = "ml";
  const customDefault = addCofidPortions(row.name, portions);
  if (customDefault) defaultPortionId = customDefault;

  const isChickenEgg = /^eggs,\s*chicken\b/i.test(row.name);
  return {
    id: `cofid:${row.code}`,
    name: displayName.slice(0, 160),
    brand: "",
    foodType: drink ? "drink" : "food",
    source: "UK CoFID",
    sourceUrl,
    basisAmount: 100,
    basisUnit,
    calories: row.calories,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    fibreG: row.fibreG,
    portions,
    defaultPortionId,
    qualityMeta: { cofidGroup: row.group },
    details: {
      provenance: "reference",
      ...(isChickenEgg ? { aliases: ["Chicken eggs"] } : {}),
    },
  };
}

const index = cofid.map((row) => {
  const displayName = formatCofidDisplayName(row.name);
  const dummyPortions: FoodMeasure[] = [];
  addCofidPortions(row.name, dummyPortions);
  const portionWords = foodSearchWords(dummyPortions.map((p) => p.label).join(" "));
  const primaryWords = foodSearchWords(displayName);
  const rawWords = foodSearchWords(row.name);
  const isChickenEgg = /^eggs,\s*chicken\b/i.test(row.name);
  return {
    row,
    isChickenEgg,
    primaryWords,
    searchableWords: [...new Set([...primaryWords, ...portionWords, ...rawWords])],
  };
});
const byId = new Map(cofid.map((row) => [`cofid:${row.code}`, row]));

export function searchCatalogue(query: string, limit = 16, type?: "food" | "drink") {
  const terms = foodSearchWords(query);
  if (!terms.length) return [];
  const hasChickenTerm = terms.includes("chicken");
  const hasEggTerm = terms.includes("egg");

  return index
    .map(({ row, isChickenEgg, primaryWords, searchableWords }) => {
      if (isChickenEgg && hasChickenTerm && !hasEggTerm) {
        return { row, score: Infinity };
      }
      const primaryScore = foodWordScore(primaryWords, terms);
      const extendedScore = Number.isFinite(primaryScore) ? primaryScore : foodWordScore(searchableWords, terms) + 2;
      return { row, score: extendedScore };
    })
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score || a.row.name.length - b.row.name.length)
    .map(({ row }) => cofidFood(row))
    .filter((food) => !type || food.foodType === type)
    .slice(0, limit);
}

export function catalogueById(id: string) {
  const row = byId.get(id);
  return row ? cofidFood(row) : null;
}

export const catalogueCount = cofid.length;
