// Short family meals and cold school lunches. Links lead to the publisher's full recipe
// and, where available, its video. Our steps are brief, original weeknight adaptations.
const commons = (file) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640`;
const photoPage = (file) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`;
const ing = (name, qty = 1, unit = '', market = 'Giant') => ({ name, qty, unit, market });
const recipe = (id, name, cuisine, minutes, image, source, ingredients, steps, note = '') => ({
  id, name, cuisine, minutes, image: image ? commons(image) : '', photoPage: image ? photoPage(image) : '',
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

const lunch = (format, ...args) => ({ ...recipe(...args), format });

export const LUNCHES = [
  lunch('sandwich', 'cranberrycroissant', 'Cranberry chicken salad croissant', 'American', 12,
    'Chicken salad croissant at Collage Catering (4670091146).jpg',
    'https://www.budgetbytes.com/chicken-salad-traditional/',
    [ing('Mini croissants', 1, 'pack'), ing('Cooked chicken', 1, 'lb'), ing('Dried cranberries', 1, 'bag'), ing('Celery', 1, 'bunch'), ing('Greek yogurt', 1, 'tub')],
    ['Toss chopped cooked chicken with a spoon of Greek yogurt, sliced celery, and a few dried cranberries.', 'Fill a mini croissant. Pack extra celery sticks for crunch.']),
  lunch('sandwich', 'caesarwrap', 'Crunchy chicken Caesar wrap', 'American', 10,
    'Wegmans Chicken Caesar Wheat Wrap.jpeg',
    'https://www.budgetbytes.com/chicken-caesar-wrap/',
    [ing('Flour tortillas', 1, 'pack'), ing('Cooked chicken', 1, 'lb'), ing('Romaine lettuce', 1, 'head'), ing('Parmesan', 1, 'pack'), ing('Caesar dressing', 1, 'bottle')],
    ['Toss dry chopped romaine and cooked chicken with a little dressing and Parmesan.', 'Roll it up in a tortilla, then cut it in half.']),
  lunch('pasta', 'capresepasta', 'Tomato and mozzarella pasta salad', 'Mediterranean', 10,
    'Pasta salad with cherry tomatoes.jpg',
    'https://www.budgetbytes.com/tomato-mozzarella-pasta-salad/',
    [ing('Bow tie pasta', 1, 'box'), ing('Cherry tomatoes', 1, 'pint'), ing('Mozzarella pearls', 1, 'pack'), ing('Cooked chicken', 1, 'lb'), ing('Italian dressing', 1, 'bottle')],
    ['Cook and chill the bow tie pasta the night before.', 'In the morning, toss it with halved tomatoes, mozzarella, cooked chicken, and a splash of dressing.'],
    'The morning time assumes the pasta and chicken are ready.'),
  lunch('pasta', 'sesamenoodles', 'Sesame chicken noodle cups', 'American', 12,
    'Cold Sesame Noodles, shredded chicken, pickled cucumbers, crispy garlic, crushed peanuts, scallions, sesame dressing, chicken broth, yu choy (31967905702).jpg',
    'https://www.budgetbytes.com/cold-peanut-noodle-salad/',
    [ing('Spaghetti', 1, 'box'), ing('Cooked chicken', 1, 'lb'), ing('Cucumber', 1), ing('Carrots', 1, 'bag'), ing('Soy sauce', 1, 'bottle'), ing('Sesame oil', 1, 'bottle'), ing('Lime', 1)],
    ['Cook and chill the spaghetti the night before.', 'Toss cold noodles with cooked chicken, cucumber strips, grated carrot, and a little soy sauce, sesame oil, and lime.'],
    'This version uses a sesame and lime dressing. The linked recipe and photo show peanut versions.'),
  lunch('snack box', 'crackerstacks', 'Build your own cheddar cracker stacks', 'American', 8,
    'Lock & Lock bento lunch with puzzle cheese and crackers, salami and grapes (8614512841).jpg',
    'https://www.budgetbytes.com/the-cheese-board-lunch-box/',
    [ing('Whole grain crackers', 1, 'box'), ing('Cheddar slices', 1, 'pack'), ing('Salami slices', 1, 'pack'), ing('Grapes', 1, 'bag'), ing('Snap peas', 1, 'bag')],
    ['Cut cheddar into squares or use a small cookie cutter.', 'Pack salami, grapes, and snap peas in compartments. Keep crackers in their own dry pocket so the kids can stack them at lunch.']),
  lunch('snack box', 'hummusdunkers', 'Rainbow hummus dunker box', 'Mediterranean', 10,
    'Vegetables and Hummus (7271118362).jpg',
    'https://www.budgetbytes.com/the-hummus-lunch-box/',
    [ing('Hummus', 1, 'tub'), ing('Pita bread', 1, 'pack'), ing('Baby carrots', 1, 'bag'), ing('Mini sweet peppers', 1, 'bag'), ing('Cucumber', 1)],
    ['Spoon hummus into a small sealed cup.', 'Slice pita into triangles and pack it with orange carrots, red pepper strips, and green cucumber sticks for dipping.']),
  lunch('bowl', 'tacocrunch', 'Black bean and corn taco crunch bowl', 'American', 10,
    'Corn and black bean salad.jpg',
    'https://www.budgetbytes.com/cowboy-caviar/',
    [ing('Canned black beans', 1, 'can'), ing('Canned corn', 1, 'can'), ing('Red bell pepper', 1), ing('Lime', 1), ing('Shredded cheddar', 1, 'bag'), ing('Tortilla chips', 1, 'bag')],
    ['Drain and rinse the beans and corn. Toss with diced bell pepper, lime juice, and a pinch of salt.', 'Top with a little cheddar and pack tortilla chips separately for scooping.']),
  lunch('bowl', 'greekchickpeas', 'Greek chickpea crunch bowl', 'Mediterranean', 10,
    'Colorful healthy Chickpea Salad.jpg',
    'https://www.budgetbytes.com/chimichurri-chickpea-salad/',
    [ing('Canned chickpeas', 1, 'can'), ing('Cucumber', 1), ing('Cherry tomatoes', 1, 'pint'), ing('Feta', 1, 'pack'), ing('Lemon', 1), ing('Pita bread', 1, 'pack')],
    ['Toss rinsed chickpeas with cucumber, halved tomatoes, feta, and a squeeze of lemon.', 'Pack pita triangles separately. Skip onions or spicy dressing for a milder bowl.']),
  lunch('breakfast', 'berrycrunch', 'Berry crumble yogurt cup and egg', 'American', 8,
    'Yogurt parfait with granola and blueberries in shot glasses with silverware spoons (17098581522).jpg',
    'https://weelicious.com/top-10-snacks/',
    [ing('Greek yogurt', 1, 'tub'), ing('Blueberries', 1, 'pint'), ing('Strawberries', 1, 'pint'), ing('Granola', 1, 'bag'), ing('Eggs', 1, 'dozen')],
    ['Layer yogurt with berries in a small container.', 'Pack granola separately to sprinkle on at lunch. Add a hard-boiled egg prepared the night before.']),
  lunch('breakfast', 'mangooats', 'Mango and coconut overnight oats', 'American', 5,
    'Tropical Fruit & Nut Overnight Oats Bowl.jpg',
    'https://www.budgetbytes.com/overnight-oats-base-recipe-plus-variations/',
    [ing('Rolled oats', 1, 'canister'), ing('Milk', 1, 'carton'), ing('Greek yogurt', 1, 'tub'), ing('Frozen mango', 1, 'bag'), ing('Unsweetened shredded coconut', 1, 'bag'), ing('Cheese sticks', 1, 'pack')],
    ['The night before, stir rolled oats, milk, yogurt, and chopped mango together and refrigerate.', 'In the morning, add coconut and pack a cheese stick on the side.'],
    'Allow five minutes for assembly the night before.'),
];

const LUNCH_FORMATS = ['sandwich', 'pasta', 'snack box', 'bowl', 'breakfast'];

// Lower-carb companions are served alongside the household's regular meal. They
// replace the rice, bread or starchy side; they are culinary options, not measured macros.
export const LOW_CARB_DINNERS = [
  recipe('lc_suya', 'Chicken suya salad', 'Nigerian', 25, '',
    'https://www.allnigerianrecipes.com/salad/chicken-suya-salad/',
    [ing('Chicken breast', 1, 'lb'), ing('Suya spice', 1, 'jar', 'Nelia African Market'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1), ing('Tomatoes', 2)],
    ['Rub chicken with suya spice and cook until done.', 'Slice over lettuce, cucumber and tomatoes.', 'Serve without the rice or bread; put extra spice on the side.']),
  recipe('lc_egg', 'Egg stew with sautéed spinach', 'Nigerian', 25, 'Nigerian egg stew with boiled white potatoes.jpg',
    'https://www.allnigerianrecipes.com/stews/egg-stew/',
    [ing('Eggs', 1, 'dozen'), ing('Tomatoes', 3), ing('Onion', 1), ing('Red bell pepper', 1), ing('Baby spinach', 1, 'bag')],
    ['Simmer tomato, onion and pepper into a thick sauce.', 'Stir in beaten eggs.', 'Sauté spinach and spoon the stew over it instead of potatoes.'],
    'The photo shows egg stew with potatoes; this version uses spinach.'),
  recipe('lc_efo', 'Efo riro with chicken', 'Nigerian', 35, 'Efo riro.jpg',
    'https://www.allnigerianrecipes.com/soups/efo-riro-recipe-diaspora/',
    [ing('Frozen spinach', 2, 'bag'), ing('Chicken thighs', 1, 'lb'), ing('Red bell pepper', 2), ing('Onion', 1), ing('Tomato paste', 1, 'can'), ing('Red palm oil', 1, 'bottle', 'Nelia African Market')],
    ['Cook chicken while simmering blended peppers, onion and tomato paste.', 'Add spinach and a little palm oil; simmer until tender.', 'Serve as a bowl without a swallow or rice.']),
  recipe('lc_pepper', 'Nigerian chicken pepper soup', 'Nigerian', 35, 'Chicken pepper soup.jpg',
    'https://www.allnigerianrecipes.com/restaurant/chicken-pepper-soup/',
    [ing('Chicken thighs', 2, 'lb'), ing('Onion', 1), ing('Pepper soup spice', 1, 'jar', 'Nelia African Market'), ing('Chicken broth', 1, 'carton'), ing('Spinach', 1, 'bag')],
    ['Simmer chicken in broth with onion and pepper soup spice until fully cooked.', 'Add spinach near the end.', 'Serve in bowls; offer rice separately to family members who want it.']),
  recipe('lc_lettuce', 'Chicken lettuce cups', 'American', 25, '',
    'https://www.budgetbytes.com/chicken-lettuce-wraps/',
    [ing('Ground chicken', 1, 'lb'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1), ing('Soy sauce', 1, 'bottle'), ing('Lime', 2)],
    ['Brown ground chicken with a little soy sauce.', 'Add cucumber and lime.', 'Spoon into crisp lettuce leaves.']),
  recipe('lc_bulgogi', 'Bulgogi lettuce cups', 'Korean', 30, 'Bulgogi.JPG',
    'https://www.maangchi.com/recipe/bulgogi',
    [ing('Thin-sliced beef', 1, 'lb', 'H Mart Frederick'), ing('Romaine lettuce', 1, 'head'), ing('Soy sauce', 1, 'bottle'), ing('Onion', 1), ing('Cucumber', 1)],
    ['Season beef with soy sauce and onion, then sear.', 'Fill lettuce leaves with beef and cucumber.', 'Keep rice on the table for anyone eating the regular version.'],
    'The photo shows bulgogi; serve it in lettuce instead of rice.'),
  recipe('lc_butter', 'Butter chicken with cauliflower rice', 'Indian', 30, 'Butter chicken and naan chicken.jpg',
    'https://www.indianhealthyrecipes.com/butter-chicken/',
    [ing('Chicken thighs', 2, 'lb'), ing('Tomato sauce', 1, 'jar'), ing('Heavy cream', 1, 'carton'), ing('Garam masala', 1, 'jar'), ing('Frozen cauliflower rice', 1, 'bag')],
    ['Cook chicken with garam masala, then simmer in tomato sauce.', 'Stir in cream and heat cauliflower rice separately.', 'Serve chicken over cauliflower rice instead of naan.'],
    'The photo shows naan; this version uses cauliflower rice.'),
  recipe('lc_greek', 'Greek chicken salad', 'Mediterranean', 30, '',
    'https://www.themediterraneandish.com/greek-chicken-souvlaki-recipe-tzatziki/',
    [ing('Chicken breast', 1, 'lb'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1), ing('Tomatoes', 2), ing('Greek yogurt', 1, 'tub'), ing('Lemon', 2)],
    ['Cook lemon-seasoned chicken until done.', 'Slice over lettuce, cucumber and tomatoes.', 'Add yogurt sauce instead of pita.']),
  recipe('lc_thai', 'Thai chicken lettuce wraps', 'Thai', 25, '',
    'https://www.budgetbytes.com/chicken-lettuce-wraps/',
    [ing('Ground chicken', 1, 'lb'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1), ing('Lime', 2), ing('Soy sauce', 1, 'bottle')],
    ['Brown ground chicken with a little soy sauce.', 'Add cucumber and lime.', 'Spoon into lettuce leaves instead of noodles.']),
  recipe('lc_shawarma', 'Chicken shawarma salad bowls', 'Middle Eastern', 35, 'Chicken swarma with salad.jpg',
    'https://www.themediterraneandish.com/chicken-shawarma-salad-bowls/',
    [ing('Chicken thighs', 2, 'lb'), ing('Shawarma seasoning', 1, 'jar'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1), ing('Tomatoes', 2), ing('Greek yogurt', 1, 'tub')],
    ['Season and cook chicken until done.', 'Slice over lettuce, cucumber and tomato.', 'Add a spoon of yogurt sauce; skip the pita.']),
];

export const LOW_CARB_LUNCHES = [
  recipe('lc_turkey', 'Turkey and cheese lettuce wraps', 'American', 10, '',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Turkey slices', 1, 'pack'), ing('Cheddar slices', 1, 'pack'), ing('Romaine lettuce', 1, 'head'), ing('Cucumber', 1)],
    ['Roll turkey and cheese inside dry lettuce leaves.', 'Add cucumber sticks and pack with a cold pack.']),
  recipe('lc_chicken', 'Chicken ranch lettuce cups', 'American', 12, '',
    'https://www.budgetbytes.com/chicken-lettuce-wraps/',
    [ing('Cooked chicken', 1, 'lb'), ing('Romaine lettuce', 1, 'head'), ing('Ranch dressing', 1, 'bottle'), ing('Cucumber', 1)],
    ['Fill lettuce cups with cooked chicken and diced cucumber.', 'Pack dressing separately, with a cold pack.']),
  recipe('lc_ham', 'Ham and cheese rollups', 'American', 10, '',
    'https://weelicious.com/10-best-back-to-school-sandwich-recipes/',
    [ing('Ham slices', 1, 'pack'), ing('Cheddar slices', 1, 'pack'), ing('Cucumber', 1)],
    ['Roll cheese inside ham slices and cut into bite-size pieces.', 'Add cucumber slices and a cold pack.']),
  recipe('lc_tuna', 'Tuna cucumber boats', 'American', 15, '',
    'https://www.budgetbytes.com/tuna-wrap/',
    [ing('Canned tuna', 2, 'can'), ing('Cucumber', 2), ing('Mayonnaise', 1, 'jar'), ing('Romaine lettuce', 1, 'head')],
    ['Mix drained tuna with a little mayo.', 'Scoop seeds from halved cucumbers and fill with tuna.', 'Pack chilled; add lettuce on the side.']),
  recipe('lc_egg_salad', 'Egg salad lettuce cups', 'American', 15, '',
    'https://www.budgetbytes.com/easy-egg-salad/',
    [ing('Eggs', 1, 'dozen'), ing('Romaine lettuce', 1, 'head'), ing('Mayonnaise', 1, 'jar'), ing('Cucumber', 1)],
    ['Use hard-boiled eggs prepared ahead; chop with a little mayo.', 'Pack lettuce separately to keep it crisp.', 'Fill cups at lunch, keeping everything cold.']),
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
  const lunches = LUNCH_FORMATS.map((_, i) => {
    const formatIndex = (i + week) % LUNCH_FORMATS.length;
    const format = LUNCH_FORMATS[formatIndex];
    const options = LUNCHES.filter((meal) => meal.format === format);
    return options[(week + formatIndex) % options.length].id;
  });
  return { dinners, lunches };
}

export const findRecipe = (id) => [...DINNERS, ...LUNCHES, ...LOW_CARB_DINNERS, ...LOW_CARB_LUNCHES].find((r) => r.id === id);
export function ingredientShop(ingredient) {
  const local = ingredient.market === 'Nelia African Market'
    ? { name: 'Nelia African Market, Frederick', href: 'https://neliaafricanmarketllc.net/' }
    : ingredient.market === 'H Mart Frederick'
      ? { name: 'H Mart store finder', href: 'https://www.hmart.com/store' }
      : { name: 'Giant, Urbana', href: 'https://stores.giantfood.com/md/frederick/3530-sugarloaf-parkway' };
  return { local, product: `https://www.walmart.com/search?q=${encodeURIComponent(ingredient.name)}` };
}
