// Short family meals and cold school lunches. Links lead to the publisher's full recipe
// and, where available, its video. Our steps are brief, original weeknight adaptations.
const commons = (file) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640`;
const photoPage = (file) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`;
const ing = (name, qty = 1, unit = '', market = 'Giant') => ({ name, qty, unit, market });
const recipe = (id, name, cuisine, minutes, image, source, ingredients, steps, note = '') => ({
  id, name, cuisine, minutes, image: commons(image), photoPage: photoPage(image),
  source, ingredients, steps, note,
});

export const DINNERS = [
  recipe('jollof', 'Weeknight jollof rice and chicken', 'Nigerian', 45, 'Jollof rice and grilled chicken.jpg',
    'https://www.allnigerianrecipes.com/rice/jollof-rice-delicious/',
    [ing('Parboiled rice', 2, 'lb'), ing('Tomato paste', 1, 'can'), ing('Red bell pepper', 2), ing('Onion', 1), ing('Chicken thighs', 2, 'lb'), ing('Chicken broth', 1, 'carton'), ing('Curry powder', 1, 'jar')],
    ['Blend peppers and onion with tomato paste. Simmer the sauce with curry powder.', 'Add rice and broth; cover until tender. Roast or air-fry the chicken while the rice cooks.', 'Keep extra pepper on the side for children.'],
    'Use a blender sauce made the night before to save time.'),
  recipe('beans', 'Beans porridge with plantain', 'Nigerian', 25, 'Beans porridge and fried plantains.jpg',
    'https://www.allnigerianrecipes.com/beans/beans-porridge/',
    [ing('Canned black-eyed peas', 3, 'can'), ing('Plantain', 3, '', 'Nelia African Market'), ing('Onion', 1), ing('Tomato paste', 1, 'can'), ing('Red palm oil', 1, 'bottle', 'Nelia African Market')],
    ['Warm rinsed canned beans with onion, tomato paste, a little water and palm oil.', 'Pan-fry or air-fry sliced plantain.', 'Serve the plantain beside the beans.'],
    'This is a quick canned-bean adaptation of the linked longer recipe.'),
  recipe('friedrice', 'Nigerian fried rice with vegetables', 'Nigerian', 30, 'Fried rice and fried chicken.jpg',
    'https://www.allnigerianrecipes.com/rice/fried-rice/',
    [ing('Parboiled rice', 2, 'lb'), ing('Frozen mixed vegetables', 1, 'bag'), ing('Chicken breast', 1, 'lb'), ing('Onion', 1), ing('Chicken broth', 1, 'carton'), ing('Curry powder', 1, 'jar')],
    ['Cook rice in seasoned broth or use chilled rice prepared ahead.', 'Sauté diced chicken and onion, then add mixed vegetables.', 'Toss everything together with curry powder until hot.']),
  recipe('eggstew', 'Nigerian egg sauce with potatoes', 'Nigerian', 25, 'Nigerian egg stew with boiled white potatoes.jpg',
    'https://www.allnigerianrecipes.com/stews/egg-stew/',
    [ing('Eggs', 1, 'dozen'), ing('Tomatoes', 4), ing('Onion', 1), ing('Red bell pepper', 1), ing('Potatoes', 2, 'lb')],
    ['Boil or microwave diced potatoes until tender.', 'Simmer chopped tomato, onion and pepper into a thick sauce.', 'Stir in beaten eggs gently and serve over potatoes.'],
    'The linked recipe has more ways to serve this egg sauce.'),
  recipe('cajun', 'Creamy Cajun chicken pasta', 'American', 30, 'Pasta picture.jpg',
    'https://www.budgetbytes.com/one-pot-creamy-cajun-chicken-pasta/',
    [ing('Penne pasta', 1, 'box'), ing('Chicken breast', 1, 'lb'), ing('Cream cheese', 1, 'tub'), ing('Diced tomatoes', 1, 'can'), ing('Cajun seasoning', 1, 'jar')],
    ['Brown diced chicken with mild Cajun seasoning.', 'Simmer pasta and tomatoes with water until tender.', 'Stir in cream cheese until smooth.']),
  recipe('quesadilla', 'BBQ chicken quesadillas', 'American', 20, 'Chicken quesadilla.jpg',
    'https://www.budgetbytes.com/ultimate-bbq-chicken-quesadillas/',
    [ing('Cooked chicken', 1, 'lb'), ing('Flour tortillas', 1, 'pack'), ing('Shredded cheddar', 1, 'bag'), ing('BBQ sauce', 1, 'bottle')],
    ['Toss cooked chicken with BBQ sauce.', 'Add chicken and cheese to tortillas and fold.', 'Toast in a skillet until crisp.']),
  recipe('padseeew', 'Thai chicken noodles', 'Thai', 30, 'Chicken pad see ew at Rice and Noodles Thai Restaurant, Franconia.jpg',
    'https://hot-thai-kitchen.com/pad-see-ew-vermicelli/',
    [ing('Rice noodles', 1, 'pack', 'H Mart Frederick'), ing('Chicken breast', 1, 'lb'), ing('Broccoli', 1, 'head'), ing('Soy sauce', 1, 'bottle'), ing('Eggs', 1, 'dozen')],
    ['Soak the noodles according to the package.', 'Stir-fry chicken and broccoli; push aside and scramble eggs.', 'Toss with noodles and soy sauce.'],
    'Follow the linked video for noodle technique.'),
  recipe('bulgogi', 'Korean beef bulgogi bowls', 'Korean', 30, 'Bulgogi.JPG',
    'https://www.maangchi.com/recipe/easy-bulgogi',
    [ing('Thin-sliced beef', 1, 'lb', 'H Mart Frederick'), ing('Rice', 2, 'lb'), ing('Soy sauce', 1, 'bottle'), ing('Onion', 1), ing('Cucumber', 1)],
    ['Mix beef with soy sauce and sliced onion; let it sit while rice cooks.', 'Sear the beef in a hot skillet.', 'Serve with rice and cucumber.']),
  recipe('butterchicken', 'Shortcut butter chicken', 'Indian', 30, 'Butter chicken and naan chicken.jpg',
    'https://www.indianhealthyrecipes.com/butter-chicken/',
    [ing('Chicken thighs', 2, 'lb'), ing('Tomato sauce', 1, 'jar'), ing('Heavy cream', 1, 'carton'), ing('Garam masala', 1, 'jar'), ing('Naan', 1, 'pack')],
    ['Brown bite-size chicken with garam masala.', 'Simmer with tomato sauce until the chicken is fully cooked.', 'Stir in cream and serve with naan.'],
    'A faster adaptation; the linked recipe gives the traditional method.'),
  recipe('souvlaki', 'Greek chicken pita bowls', 'Mediterranean', 30, 'Chicken souvlaki pita with french fries.jpg',
    'https://www.themediterraneandish.com/greek-chicken-souvlaki-recipe-tzatziki/',
    [ing('Chicken breast', 1, 'lb'), ing('Pita bread', 1, 'pack'), ing('Cucumber', 1), ing('Greek yogurt', 1, 'tub'), ing('Lemon', 2), ing('Tomatoes', 3), ing('Garlic', 1, 'bulb'), ing('Oregano', 1, 'jar')],
    ['Cook chicken with lemon, garlic and oregano.', 'Mix yogurt with diced cucumber and lemon.', 'Fill pitas with chicken, tomato and sauce.'],
    'The photo shows a similar chicken wrap.'),
  recipe('shawarma', 'Chicken shawarma wraps', 'Middle Eastern', 40, 'Chicken Sharwama.jpg',
    'https://www.themediterraneandish.com/chicken-shawarma-recipe/',
    [ing('Chicken thighs', 2, 'lb'), ing('Pita bread', 1, 'pack'), ing('Greek yogurt', 1, 'tub'), ing('Cucumber', 1), ing('Lemon', 2), ing('Shawarma seasoning', 1, 'jar')],
    ['Coat chicken with seasoning, yogurt and lemon.', 'Roast or air-fry until cooked through.', 'Slice into pitas with cucumber and yogurt sauce.']),
];

export const LUNCHES = [
  recipe('turkeywrap', 'Turkey and cheese wrap', 'American', 10, 'Turkey and cheese sandwich.jpg',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Flour tortillas', 1, 'pack'), ing('Turkey slices', 1, 'pack'), ing('Cheddar slices', 1, 'pack'), ing('Romaine lettuce', 1, 'head')],
    ['Layer turkey, cheese and lettuce in a tortilla.', 'Roll tightly and cut into halves.', 'Pack with fruit and a cold pack.']),
  recipe('chickenpinwheel', 'Chicken ranch pinwheels', 'American', 12, 'Turkey and cheese sandwich.jpg',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Flour tortillas', 1, 'pack'), ing('Cooked chicken', 1, 'lb'), ing('Cream cheese', 1, 'tub'), ing('Ranch dressing', 1, 'bottle')],
    ['Spread a thin layer of cream cheese and ranch on tortillas.', 'Add shredded cooked chicken, roll and slice.', 'Chill in the lunchbox with a cold pack.']),
  recipe('panini', 'Ham and cheese mini panini', 'American', 15, 'Turkey and cheese sandwich.jpg',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Sandwich bread', 1, 'loaf'), ing('Ham slices', 1, 'pack'), ing('Cheddar slices', 1, 'pack')],
    ['Layer ham and cheese between bread.', 'Toast in a skillet or panini press.', 'Cool fully before packing with a cold pack.']),
  recipe('pizzapinwheel', 'Pizza pinwheels', 'American', 12, 'Cheese quesadilla.jpg',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Flour tortillas', 1, 'pack'), ing('Pizza sauce', 1, 'jar'), ing('Shredded mozzarella', 1, 'bag'), ing('Turkey pepperoni', 1, 'pack')],
    ['Spread pizza sauce thinly on tortillas.', 'Add cheese and turkey pepperoni, then roll and slice.', 'Pack cold with fruit and a cold pack.']),
  recipe('tuna', 'Crunchy tuna wrap', 'American', 15, 'Turkey and cheese sandwich.jpg',
    'https://www.budgetbytes.com/tuna-wrap/',
    [ing('Canned tuna', 2, 'can'), ing('Flour tortillas', 1, 'pack'), ing('Mayonnaise', 1, 'jar'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1)],
    ['Mix drained tuna with a little mayo.', 'Add lettuce and cucumber to a tortilla, then the tuna.', 'Roll and keep chilled until lunch.']),
];

export const CUISINES = ['Nigerian', 'American', 'Thai', 'Korean', 'Indian', 'Mediterranean', 'Middle Eastern'];
const DAY_MS = 86400000;
export function weekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return d;
}
export function weekKey(date = new Date()) {
  const d = weekStart(date);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
export function mealDays(date = new Date()) {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
}
export function suggestedMeals(date = new Date()) {
  const week = Math.floor(weekStart(date).getTime() / (7 * DAY_MS));
  const byCuisine = (c) => DINNERS.filter((r) => r.cuisine === c);
  const other = CUISINES.slice(2);
  const cuisineDays = ['Nigerian', 'Nigerian', 'American', 'Nigerian', ...Array.from({ length: 3 }, (_, i) => other[(week * 3 + i) % other.length])];
  const count = {};
  const dinners = cuisineDays.map((c) => {
    const list = byCuisine(c);
    const n = count[c] || 0;
    count[c] = n + 1;
    return list[(week + n) % list.length].id;
  });
  return { dinners, lunches: Array.from({ length: 5 }, (_, i) => LUNCHES[(i + week) % LUNCHES.length].id) };
}

export const findRecipe = (id) => [...DINNERS, ...LUNCHES].find((r) => r.id === id);
export function ingredientShop(ingredient) {
  const local = ingredient.market === 'Nelia African Market'
    ? { name: 'Nelia African Market, Frederick', href: 'https://neliaafricanmarketllc.net/' }
    : ingredient.market === 'H Mart Frederick'
      ? { name: 'H Mart store finder', href: 'https://www.hmart.com/store' }
      : { name: 'Giant, Urbana', href: 'https://stores.giantfood.com/md/frederick/3530-sugarloaf-parkway' };
  return { local, product: `https://www.walmart.com/search?q=${encodeURIComponent(ingredient.name)}` };
}
