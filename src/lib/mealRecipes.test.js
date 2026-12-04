import { describe, expect, it } from 'vitest';
import { CUISINES, DINNERS, LUNCHES, LOW_CARB_DINNERS, LOW_CARB_LUNCHES, findRecipe, ingredientShop, mealDays, suggestedMeals, weekKey } from './mealRecipes.js';
import { addEntries, saveCustomMeal } from '../data/actions.js';

describe('meal planning', () => {
  it('suggests seven dinners, five cold lunches and Nigerian choices first', () => {
    const date = new Date(2026, 11, 4);
    const plan = suggestedMeals(date);
    expect(plan.dinners).toHaveLength(7);
    expect(plan.lunches).toHaveLength(5);
    expect(plan.dinners.slice(0, 2).every((id) => findRecipe(id).cuisine === 'Nigerian')).toBe(true);
    expect(plan.lunches.every((id) => findRecipe(id).minutes <= 20)).toBe(true);
    expect(CUISINES).toEqual(['Nigerian', 'American', 'Thai', 'Korean', 'Indian', 'Mediterranean', 'Middle Eastern']);
    expect(DINNERS.every((r) => r.source && r.image && r.ingredients.length)).toBe(true);
    expect(LUNCHES.length).toBeGreaterThan(5);
    expect(LOW_CARB_DINNERS.length).toBeGreaterThanOrEqual(7);
    expect(LOW_CARB_LUNCHES).toHaveLength(5);
    expect([...LOW_CARB_DINNERS, ...LOW_CARB_LUNCHES].every((r) => r.ingredients.length && r.source && !r.ingredients.some((i) => /^(rice|bread|pasta|noodles|pita|potatoes)$/i.test(i.name)))).toBe(true);
    expect(weekKey(date)).toBe('2026-11-30');
    expect(mealDays(date)).toHaveLength(7);
  });
  it('includes the new dinner and school lunch recipes in the automatic rotation', () => {
    const dinnerIds = new Set();
    const lunchIds = new Set();
    for (let week = 0; week < 8; week++) {
      const { dinners, lunches } = suggestedMeals(new Date(2026, 11, 4 + week * 7));
      dinners.forEach((id) => dinnerIds.add(id));
      lunches.forEach((id) => lunchIds.add(id));
    }
    expect([...dinnerIds]).toEqual(expect.arrayContaining([
      'okroamala', 'steakmash', 'chickencheesequesadilla', 'beeflasagna', 'chickenpestopasta', 'tomatospinachpenne', 'coconutchickenrice',
    ]));
    expect(lunchIds.has('strawberrywaffles')).toBe(true);
  });
  it('rotates five different lunch formats each week without reusing photos', () => {
    for (let i = 0; i < 8; i++) {
      const menu = suggestedMeals(new Date(2026, 11, 4 + i * 7)).lunches.map(findRecipe);
      expect(new Set(menu.map((m) => m.format)).size).toBe(5);
      expect(new Set(menu.map((m) => m.image)).size).toBe(5);
    }
    expect(LUNCHES.some((meal) => meal.id === 'pizzapinwheel')).toBe(false);
  });
  it('saves or removes a custom meal without replacing the rest of the week', async () => {
    const calls = [];
    const ctx = { account: { id: 'home' }, backend: { updateAccount: async (...args) => calls.push(args) } };
    await saveCustomMeal(ctx, '2026-11-30', 'l4', { name: '  Tuna rice bowl ', note: ' Sauce on the side ' });
    await saveCustomMeal(ctx, '2026-11-30', 'd6', { name: 'Egusi soup' });
    await saveCustomMeal(ctx, '2026-11-30', 'l4', null);
    const field = 'settings.schoolLunches.2026-11-30.l4';
    expect(calls).toEqual([
      ['home', { [field]: { name: 'Tuna rice bowl', note: 'Sauce on the side' } }],
      ['home', { 'settings.customDinners.2026-11-30.d6': { name: 'Egusi soup', note: '' } }],
      ['home', { [field]: null }],
    ]);
  });
  it('opens a real store page and a product search', () => {
    const shop = ingredientShop({ name: 'Plantain', market: 'Nelia African Market' });
    expect(shop.local.href).toContain('neliaafricanmarket');
    expect(shop.product).toContain('Plantain');
  });
  it('tags ingredients and does not double the quantity for the same recipe', async () => {
    const calls = [];
    const item = { id: 'rice', name: 'Rice', qty: 1, unit: 'lb', store: 'Giant', status: 'needed', recipeTags: [] };
    const ctx = { accountId: 'a', account: { categories: [] }, user: { uid: 'u', name: 'U' }, items: [item], backend: { commit: async (_, ops) => calls.push(ops) } };
    const tag = { id: '2026-11-30-d0-jollof', title: 'Jollof', day: 'Monday' };
    await addEntries(ctx, [{ name: 'Rice', qty: 2, unit: 'lb', recipeTag: tag }]);
    expect(calls[0][0].data).toMatchObject({ qty: 3, store: 'Giant', recipeTags: [tag] });
    ctx.items = [{ ...item, qty: 3, recipeTags: [tag] }];
    await addEntries(ctx, [{ name: 'Rice', qty: 2, unit: 'lb', recipeTag: tag }]);
    expect(calls[1][0].data.qty).toBe(3);
  });
  it('shares ingredients across paired meal versions and adds only the difference', async () => {
    const calls = [];
    const regular = { id: 'regular', title: 'Chicken shawarma wraps' };
    const lower = { id: 'lower', title: 'Chicken shawarma salad bowls' };
    const item = { id: 'chicken', name: 'Chicken thighs', qty: 3, unit: 'lb', status: 'needed', recipeTags: [regular] };
    const ctx = { accountId: 'a', account: { categories: [] }, user: { uid: 'u', name: 'U' }, items: [item], backend: { commit: async (_, ops) => calls.push(ops) } };
    const entry = { name: item.name, qty: 2, unit: 'lb', recipeTag: lower, sharedWithRecipe: { id: regular.id, qty: 1 } };
    await addEntries(ctx, [entry]);
    expect(calls[0][0].data).toMatchObject({ qty: 4, recipeTags: [regular, lower] });
    ctx.items = [{ ...item, qty: 4, recipeTags: [regular, lower] }];
    await addEntries(ctx, [entry]);
    expect(calls[1][0].data.qty).toBe(4);
  });
});
