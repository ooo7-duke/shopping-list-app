import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { addEntries, rememberNamedStores, saveMealPlan } from '../data/actions.js';
import { can } from '../lib/config.js';
import { CUISINES, DINNERS, LUNCHES, LOW_CARB_DINNERS, LOW_CARB_LUNCHES, findRecipe, ingredientShop, mealDays, suggestedMeals, weekKey } from '../lib/mealRecipes.js';

const dayLabel = (date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

const COMPANION = {
  eggstew: ['lc_egg', 'Make one batch of egg stew. Serve it with potatoes or sautéed spinach.'],
  bulgogi: ['lc_bulgogi', 'Cook the beef once. Serve it over rice or in lettuce cups.'],
  butterchicken: ['lc_butter', 'Make one pan of butter chicken. Serve it with naan or cauliflower rice.'],
  souvlaki: ['lc_greek', 'Cook the lemon chicken once. Serve it with pita or over salad.'],
  shawarma: ['lc_shawarma', 'Roast the shawarma chicken once. Serve it in pita wraps or over salad.'],
  turkeywrap: ['lc_turkey', 'Use the same turkey and cheese. Roll it in tortillas or lettuce leaves.'],
  panini: ['lc_ham', 'Use the same ham and cheese. Toast a panini or pack cold rollups.'],
  tuna: ['lc_tuna', 'Mix one bowl of tuna salad. Fill tortillas or cucumber boats.'],
};
const LOW_CARB_DINNER_DEFAULTS = ['lc_suya', 'lc_egg', 'lc_lettuce', 'lc_efo', 'lc_butter', 'lc_greek', 'lc_shawarma'];

function RecipeCard({ slot, title, recipe, choices, accepted, onSwap, onAccept, busy, editor }) {
  const [imageFailed, setImageFailed] = useState(false);
  return <article className="meal-card card">
    {recipe.image && !imageFailed && <div className="meal-photo"><img src={recipe.image} alt={recipe.name} loading="lazy" onError={() => setImageFailed(true)} /></div>}
    <div className="meal-content">
      <div className="small muted">{title} · {recipe.cuisine} · {recipe.minutes} min</div>
      <h3>{recipe.name}</h3>
      <div className="meal-actions">
        {editor && !accepted && <label className="meal-swap">Try another <select aria-label={`Choose another recipe for ${title}`} value={recipe.id} onChange={(e) => onSwap(slot, e.target.value)}>
          {CUISINES.filter((c) => choices.some((r) => r.cuisine === c)).map((c) => <optgroup key={c} label={c}>{choices.filter((r) => r.cuisine === c).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>)}
        </select></label>}
        {editor && <button className="btn primary" type="button" disabled={busy || accepted} onClick={() => onAccept(slot, recipe)}>{accepted ? 'Added to List' : busy ? 'Adding…' : 'Add ingredients to List'}</button>}
      </div>
      <details className="meal-details"><summary>Recipe, ingredients and where to buy</summary>
        {recipe.note && <p className="small muted">{recipe.note}</p>}
        <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        <a href={recipe.source} target="_blank" rel="noopener noreferrer">Full recipe and video when available ↗</a>
        {recipe.photoPage && <p className="tiny"><a href={recipe.photoPage} target="_blank" rel="noopener noreferrer">Photo credit and license ↗</a></p>}
        <h4>Ingredients</h4>
        <ul className="meal-ingredients">{recipe.ingredients.map((ing, i) => {
          const shop = ingredientShop(ing);
          return <li key={`${ing.name}-${i}`}><span aria-hidden="true">🛒</span><span><strong>{ing.name}</strong> · {ing.qty} {ing.unit}<br /><a href={shop.local.href} target="_blank" rel="noopener noreferrer">{shop.local.name}</a> · <a href={shop.product} target="_blank" rel="noopener noreferrer">See product photos and search</a></span></li>;
        })}</ul>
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
  const todayIndex = (new Date().getDay() + 6) % 7;
  const [mealType, setMealType] = useState('dinner');
  const [dinnerDay, setDinnerDay] = useState(todayIndex);
  const [lunchDay, setLunchDay] = useState(todayIndex < 5 ? todayIndex : null);
  const [weekOpen, setWeekOpen] = useState(false);
  const isDinner = mealType === 'dinner';
  const selectedDay = isDinner ? dinnerDay : lunchDay;
  const dateChoices = isDinner ? days : days.slice(0, 5);
  const choices = isDinner ? DINNERS : LUNCHES;
  const lowerChoices = isDinner ? LOW_CARB_DINNERS : LOW_CARB_LUNCHES;

  function mealFor(day) {
    const slot = (isDinner ? 'd' : 'l') + day;
    const lowerSlot = (isDinner ? 'c' : 'k') + day;
    const suggested = (isDinner ? proposed.dinners : proposed.lunches)[day];
    const regular = findRecipe(current.accepted[slot] || current.selections[slot]) || findRecipe(suggested);
    const companion = COMPANION[regular.id];
    const lowerDefault = companion?.[0] || (isDinner ? LOW_CARB_DINNER_DEFAULTS[day] : LOW_CARB_LUNCHES[day].id);
    const lower = findRecipe(current.accepted[lowerSlot] || current.selections[lowerSlot]) || findRecipe(lowerDefault);
    return { slot, lowerSlot, regular, lower, sharedMain: companion?.[0] === lower.id ? companion[1] : '' };
  }

  function chooseType(type) {
    setMealType(type);
    setWeekOpen(false);
  }

  function chooseDay(day) {
    if (isDinner) setDinnerDay(day);
    else setLunchDay(day);
    setWeekOpen(false);
  }

  async function persist(next) {
    setLocal(next);
    try { await saveMealPlan(ctx, next); }
    catch (e) { setLocal(null); throw e; }
  }
  async function swap(slot, id) {
    if (busy || current.accepted[slot]) return;
    try { await persist({ ...current, selections: { ...current.selections, [slot]: id } }); }
    catch { showToast('Could not save the meal choice. Try again.'); }
  }
  async function accept(slot, recipe, pairedSlot, pairedRecipe) {
    if (busy || current.accepted[slot]) return;
    setBusy(slot);
    const dinner = slot.startsWith('d') || slot.startsWith('c');
    const tag = { id: `${key}-${slot}-${recipe.id}`, title: `${slot.startsWith('c') || slot.startsWith('k') ? 'Low carb: ' : ''}${recipe.name}`, day: days[Number(slot.slice(1))].toLocaleDateString('en-US', { weekday: 'long' }) + (dinner ? '' : ' lunch') };
    let ingredientsAdded = false;
    try {
      const shared = pairedSlot && current.accepted[pairedSlot] === pairedRecipe.id ? pairedRecipe : null;
      const entries = recipe.ingredients.map((ingredient) => {
        const match = shared?.ingredients.find((other) => other.name === ingredient.name && other.unit === ingredient.unit);
        return {
          name: ingredient.name, qty: ingredient.qty, unit: ingredient.unit, store: ingredient.market, recipeTag: tag,
          ...(match ? { sharedWithRecipe: { id: `${key}-${pairedSlot}-${shared.id}`, qty: match.qty } } : {}),
        };
      });
      await addEntries(ctx, entries);
      ingredientsAdded = true;
      await rememberNamedStores(ctx, recipe.ingredients.map((ing) => ing.market)).catch((error) => console.warn('Could not save ingredient stores', error));
      await persist({ ...current, accepted: { ...current.accepted, [slot]: recipe.id } });
      showToast(`${recipe.name}: ingredients added to List.`);
    } catch { showToast(ingredientsAdded ? 'Ingredients were added. Try again to save the meal choice.' : 'Could not add ingredients. Try again.'); }
    finally { setBusy(''); }
  }
  const selected = selectedDay === null ? null : mealFor(selectedDay);
  const showWeek = weekOpen || selectedDay === null;
  const title = selectedDay === todayIndex ? 'Today' : (selectedDay === null ? '' : dayLabel(days[selectedDay]));
  const renderRecipe = (slot, recipe, options, pairedSlot, pairedRecipe) => (
    <RecipeCard key={`${key}-${slot}-${recipe.id}`} slot={slot} title={dayLabel(days[selectedDay])} recipe={recipe}
      choices={options} accepted={!!current.accepted[slot]} busy={busy === slot} editor={editor}
      onSwap={swap} onAccept={() => accept(slot, recipe, pairedSlot, pairedRecipe)} />
  );

  return <div className="stack meal-plan">
    <h2>Meal planning</h2>
    <div className="seg seg-fill" role="group" aria-label="Meal type">
      <button type="button" aria-pressed={isDinner} onClick={() => chooseType('dinner')}>Dinner</button>
      <button type="button" aria-pressed={!isDinner} onClick={() => chooseType('lunch')}>School lunches</button>
    </div>
    <div className="row meal-toolbar">
      <h3>{showWeek ? 'This week' : title}</h3>
      {selectedDay !== null && <button type="button" className="btn" aria-expanded={showWeek} onClick={() => setWeekOpen(!weekOpen)}>
        {showWeek ? 'Back to meal' : 'Week view'}
      </button>}
    </div>
    {showWeek ? (
      <ul className="meal-week list">
        {dateChoices.map((date, i) => {
          const meal = mealFor(i);
          return <li key={i}><button type="button" className="meal-week-day" onClick={() => chooseDay(i)}>
            <span><strong>{i === todayIndex ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'long' })}</strong><small>{date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span>
            <span>{meal.regular.name}<small>Lower carb · {meal.lower.name}</small></span>
            <span aria-hidden="true">›</span>
          </button></li>;
        })}
      </ul>
    ) : (
      <>
        {renderRecipe(selected.slot, selected.regular, choices, selected.sharedMain && selected.lowerSlot, selected.lower)}
        <details className="low-carb-option" key={selected.lowerSlot}>
          <summary>Lower carb · {selected.lower.name}</summary>
          {selected.sharedMain && <p className="small meal-shared">{selected.sharedMain} If you add both versions, shared ingredients are counted once.</p>}
          {renderRecipe(selected.lowerSlot, selected.lower, lowerChoices, selected.sharedMain && selected.slot, selected.regular)}
        </details>
      </>
    )}
    {!isDinner && <p className="small muted">Cold lunches take 10 to 15 minutes to assemble. Pack perishable foods with a cold pack.</p>}
  </div>;
}
