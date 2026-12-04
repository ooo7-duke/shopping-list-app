import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { addEntries, rememberNamedStores, saveMealPlan } from '../data/actions.js';
import { can } from '../lib/config.js';
import { CUISINES, DINNERS, LUNCHES, findRecipe, ingredientShop, mealDays, suggestedMeals, weekKey } from '../lib/mealRecipes.js';

const dayLabel = (date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

function RecipeCard({ slot, title, recipe, choices, accepted, onSwap, onAccept, busy, editor }) {
  const [imageFailed, setImageFailed] = useState(false);
  return <article className="meal-card card">
    <div className="meal-photo">{!imageFailed && recipe.image ? <img src={recipe.image} alt={recipe.name} loading="lazy" onError={() => setImageFailed(true)} /> : <span aria-hidden="true">🍽️</span>}</div>
    <div className="meal-content">
      <div className="small muted">{title} · {recipe.cuisine} · {recipe.minutes} min</div>
      <h3>{recipe.name}</h3>
      <div className="meal-actions">
        {editor && !accepted && <label className="meal-swap">Try another <select aria-label={`Choose another recipe for ${title}`} value={recipe.id} onChange={(e) => onSwap(slot, e.target.value)}>
          {CUISINES.map((c) => <optgroup key={c} label={c}>{choices.filter((r) => r.cuisine === c).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>)}
        </select></label>}
        {editor && <button className="btn primary" type="button" disabled={busy || accepted} onClick={() => onAccept(slot, recipe)}>{accepted ? 'Added to List' : busy ? 'Adding…' : 'Add ingredients to List'}</button>}
      </div>
      <details className="meal-details"><summary>Recipe, ingredients and where to buy</summary>
        {recipe.note && <p className="small muted">{recipe.note}</p>}
        <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        <a href={recipe.source} target="_blank" rel="noopener noreferrer">Full recipe and video when available ↗</a>
        <h4>Ingredients</h4>
        <ul className="meal-ingredients">{recipe.ingredients.map((ing, i) => {
          const shop = ingredientShop(ing);
          return <li key={`${ing.name}-${i}`}><span aria-hidden="true">🛒</span><span><strong>{ing.name}</strong> · {ing.qty} {ing.unit}<br /><a href={shop.local.href} target="_blank" rel="noopener noreferrer">{shop.local.name}</a> · <a href={shop.product} target="_blank" rel="noopener noreferrer">See product photos and search</a></span></li>;
        })}</ul>
        <a className="tiny muted" href={recipe.photoPage} target="_blank" rel="noopener noreferrer">Photo source and license ↗</a>
      </details>
    </div>
  </article>;
}

export default function MealPlanView() {
  const { ctx, account, role, showToast } = useApp();
  const key = weekKey();
  const proposed = suggestedMeals();
  const saved = account.settings?.mealPlan;
  const plan = saved?.week === key ? saved : { week: key, selections: {}, accepted: {} };
  const [local, setLocal] = useState(null);
  const [busy, setBusy] = useState('');
  const current = local?.week === key ? local : plan;
  const editor = can(role, 'edit');
  const days = mealDays();

  async function persist(next) {
    setLocal(next);
    try { await saveMealPlan(ctx, next); }
    catch (e) { setLocal(null); showToast('Could not save the meal plan. Try again.'); }
  }
  async function swap(slot, id) {
    if (current.accepted[slot]) return;
    await persist({ ...current, selections: { ...current.selections, [slot]: id } });
  }
  async function accept(slot, recipe) {
    if (busy || current.accepted[slot]) return;
    setBusy(slot);
    const tag = { id: `${key}-${slot}-${recipe.id}`, title: recipe.name, day: slot.startsWith('d') ? days[Number(slot.slice(1))].toLocaleDateString('en-US', { weekday: 'long' }) : days[Number(slot.slice(1))].toLocaleDateString('en-US', { weekday: 'long' }) + ' lunch' };
    try {
      await addEntries(ctx, recipe.ingredients.map((ing) => ({ name: ing.name, qty: ing.qty, unit: ing.unit, store: ing.market === 'Giant' ? 'Giant' : ing.market, recipeTag: tag })));
      await rememberNamedStores(ctx, [...new Set(recipe.ingredients.map((ing) => ing.market))]);
      await persist({ ...current, accepted: { ...current.accepted, [slot]: recipe.id } });
      showToast(`${recipe.name}: ingredients added to List.`);
    } catch (e) { showToast('Could not add all ingredients. Check the List before trying again.'); }
    finally { setBusy(''); }
  }
  const render = (slot, title, fallback, choices) => {
    const id = current.selections[slot] || fallback;
    const recipe = findRecipe(id) || findRecipe(fallback);
    return <RecipeCard key={slot} slot={slot} title={title} recipe={recipe} choices={choices} accepted={!!current.accepted[slot]} busy={busy === slot} editor={editor} onSwap={swap} onAccept={accept} />;
  };

  return <div className="stack meal-plan">
    <div className="page-intro"><h2>Meal planning</h2><p>Simple ideas for this week. Nigerian dinners come first. Change any suggestion, then add its ingredients to your shared List.</p></div>
    <p className="small muted">Week of {days[0].toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. Store and product links help you shop near Frederick and Urbana; check stock and prices with the store.</p>
    <h3>Dinner every day</h3>
    <div className="meal-grid">{days.map((d, i) => render(`d${i}`, dayLabel(d), proposed.dinners[i], DINNERS))}</div>
    <h3>School lunch · Monday to Friday</h3>
    <p className="small muted">Cold lunches that take 10 to 15 minutes in the morning. Keep perishable food chilled with a cold pack.</p>
    <div className="meal-grid">{days.slice(0, 5).map((d, i) => render(`l${i}`, dayLabel(d), proposed.lunches[i], LUNCHES))}</div>
  </div>;
}
