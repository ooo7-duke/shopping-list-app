import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { addEntries, rememberNamedStores, saveMealPlan, saveCustomMeal } from '../data/actions.js';
import Sheet from './Sheet.jsx';
import { can } from '../lib/config.js';
import { CUISINES, DINNERS, LUNCHES, LOW_CARB_DINNERS, LOW_CARB_LUNCHES, NIGERIAN_SNACKS, rotateMealChoices, findRecipe, ingredientShop, mealDays, suggestedMeals, weekKey } from '../lib/mealRecipes.js';

const dayLabel = (date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

const COMPANION = {
  eggstew: ['lc_egg', 'Make one batch of egg stew. Serve it with potatoes or sautéed spinach.'],
  bulgogi: ['lc_bulgogi', 'Cook the beef once. Serve it over rice or in lettuce cups.'],
  butterchicken: ['lc_butter', 'Make one pan of butter chicken. Serve it with naan or cauliflower rice.'],
  souvlaki: ['lc_greek', 'Cook the lemon chicken once. Serve it with pita or over salad.'],
  shawarma: ['lc_shawarma', 'Roast the shawarma chicken once. Serve it in pita wraps or over salad.'],
};
const LOW_CARB_DINNER_DEFAULTS = ['lc_suya', 'lc_egg', 'lc_lettuce', 'lc_efo', 'lc_butter', 'lc_greek', 'lc_shawarma'];

function RecipeCard({ slot, title, recipe, choices, accepted, onSwap, onAccept, busy, editor }) {
  const [imageFailed, setImageFailed] = useState(false);
  return <article className="meal-card card">
    {recipe.image && !imageFailed && <div className={recipe.format ? 'meal-photo lunch-photo' : 'meal-photo'}><img src={recipe.image} alt={recipe.name} loading="lazy" onError={() => setImageFailed(true)} /></div>}
    <div className="meal-content">
      <div className="small muted">{title} · {recipe.cuisine} · {recipe.minutes} min</div>
      <h3>{recipe.name}</h3>
      <div className="meal-actions">
        {editor && !accepted && choices?.length > 0 && <label className="meal-swap">Try another <select aria-label={`Choose another recipe for ${title}`} value={recipe.id} onChange={(e) => onSwap(slot, e.target.value)}>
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

function CustomMealSheet({ date, type, meal, hadIngredients, onSave, onClose }) {
  const [name, setName] = useState(meal?.name || '');
  const [note, setNote] = useState(meal?.note || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dinner = type === 'dinner';

  async function save(value) {
    if (saving || (value && !value.name.trim())) return;
    setSaving(true);
    setError('');
    try { await onSave(value); }
    catch { setError(`Could not save this ${type}. Try again.`); }
    finally { setSaving(false); }
  }

  return <Sheet title={meal ? `Edit your ${type}` : `Add your own ${type}`} onClose={() => { if (!saving) onClose(); }}>
    <form className="stack" onSubmit={(event) => { event.preventDefault(); save({ name, note }); }}>
      <p className="small muted">{dayLabel(date)}</p>
      <label className="field"><span>{dinner ? 'Dinner name' : 'Lunch name'}</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder={dinner ? 'e.g., Jollof rice and roasted chicken' : 'e.g., Turkey and avocado pita'} required /></label>
      <label className="field"><span>{dinner ? 'Prep note (optional)' : 'Packing note (optional)'}</span><textarea className="input" value={note} onChange={(event) => setNote(event.target.value)} maxLength={240} rows={3} placeholder={dinner ? 'e.g., Make the sauce the night before' : 'e.g., Pack the dressing separately'} /></label>
      {hadIngredients && <p className="small muted">Ingredients already added from a recipe will stay on your List.</p>}
      {error && <p className="small" role="alert">{error}</p>}
      <div className="row wrap">
        <button type="submit" className="btn primary" disabled={saving || !name.trim()}>{saving ? 'Saving…' : `Save ${type}`}</button>
        {meal && <button type="button" className="btn" disabled={saving} onClick={() => save(null)}>{`Use suggested ${type}`}</button>}
      </div>
    </form>
  </Sheet>;
}

export default function MealPlanView({ mealType, mealDay, onChooseType, onChooseDay, onWeek }) {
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
  const [editingMeal, setEditingMeal] = useState('');
  useEffect(() => setEditingMeal(''), [mealType, mealDay]);
  const isDinner = mealType !== 'lunch';
  const mealName = isDinner ? 'dinner' : 'lunch';
  const customMeals = account.settings?.[isDinner ? 'customDinners' : 'schoolLunches']?.[key];
  const selectedDay = /^[0-6]$/.test(mealDay) && Number(mealDay) < (isDinner ? 7 : 5) ? Number(mealDay) : null;
  const dateChoices = isDinner ? days : days.slice(0, 5);
  const choices = isDinner ? DINNERS : LUNCHES;
  const lowerChoices = isDinner ? LOW_CARB_DINNERS : LOW_CARB_LUNCHES;

  function mealFor(day) {
    const slot = (isDinner ? 'd' : 'l') + day;
    const lowerSlot = (isDinner ? 'c' : 'k') + day;
    const suggested = (isDinner ? proposed.dinners : proposed.lunches)[day];
    const regular = findRecipe(current.accepted[slot]) || findRecipe(current.selections[slot]) || findRecipe(suggested);
    const companion = COMPANION[regular.id];
    const lowerDefault = companion?.[0] || (isDinner ? LOW_CARB_DINNER_DEFAULTS[day] : LOW_CARB_LUNCHES[day].id);
    const lower = findRecipe(current.accepted[lowerSlot] || current.selections[lowerSlot]) || findRecipe(lowerDefault);
    const custom = customMeals?.[slot];
    return { slot, lowerSlot, regular, lower, custom, sharedMain: companion?.[0] === lower.id ? companion[1] : '' };
  }

  async function persist(next) {
    setLocal(next);
    try { await saveMealPlan(ctx, next); }
    catch (e) { setLocal(null); throw e; }
  }
  async function swap(slot, id) {
    if (busy || findRecipe(current.accepted[slot])) return;
    try { await persist({ ...current, selections: { ...current.selections, [slot]: id } }); }
    catch { showToast('Could not save the meal choice. Try again.'); }
  }
  async function accept(slot, recipe, pairedSlot, pairedRecipe) {
    if (busy || findRecipe(current.accepted[slot])) return;
    setBusy(slot);
    const dinner = slot.startsWith('d') || slot.startsWith('c');
    const snack = slot.startsWith('snack-');
    const tag = { id: `${key}-${slot}-${recipe.id}`, title: `${slot.startsWith('c') || slot.startsWith('k') ? 'Low carb: ' : ''}${recipe.name}`, day: snack ? 'Snack' : days[Number(slot.slice(1))].toLocaleDateString('en-US', { weekday: 'long' }) + (dinner ? '' : ' lunch') };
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
  const showWeek = selectedDay === null;
  const title = selectedDay === todayIndex ? 'Today' : (selectedDay === null ? '' : dayLabel(days[selectedDay]));
  const renderRecipe = (slot, recipe, options, pairedSlot, pairedRecipe) => (
    <RecipeCard key={`${key}-${slot}-${recipe.id}`} slot={slot} title={dayLabel(days[selectedDay])} recipe={recipe}
      choices={rotateMealChoices(options, key)} accepted={current.accepted[slot] === recipe.id} busy={busy === slot} editor={editor}
      onSwap={swap} onAccept={() => accept(slot, recipe, pairedSlot, pairedRecipe)} />
  );

  return <div className="stack meal-plan">
    <h2>Meal planning</h2>
    <div className="seg seg-fill" role="group" aria-label="Meal type">
      <button type="button" aria-pressed={isDinner} onClick={() => onChooseType('dinner')}>Dinner</button>
      <button type="button" aria-pressed={!isDinner} onClick={() => onChooseType('lunch')}>School lunches</button>
    </div>
    <div className="row meal-toolbar">
      <h3>{showWeek ? 'This week' : title}</h3>
      {selectedDay !== null && <button type="button" className="btn" aria-expanded={showWeek} onClick={onWeek}>
        Week view
      </button>}
    </div>
    {showWeek ? (
      <ul className="meal-week list">
        {dateChoices.map((date, i) => {
          const meal = mealFor(i);
          return <li key={i}><button type="button" className="meal-week-day" onClick={() => onChooseDay(i)}>
            <span><strong>{i === todayIndex ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'long' })}</strong><small>{date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span>
            <span>{meal.custom ? meal.custom.name : meal.regular.name}<small>{meal.custom ? `Your ${mealName}` : `Lower carb · ${meal.lower.name}`}</small></span>
            <span aria-hidden="true">›</span>
          </button></li>;
        })}
      </ul>
    ) : (
      <>
        {editor && <button type="button" className="btn" onClick={() => setEditingMeal(selected.slot)}>{selected.custom ? `Edit your ${mealName}` : `Add your own ${mealName}`}</button>}
        {selected.custom ? (
          <article className="card custom-meal">
            <div className="small muted">Your {mealName}</div>
            <h3>{selected.custom.name}</h3>
            {selected.custom.note && <p>{selected.custom.note}</p>}
          </article>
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
      </>
    )}
    {showWeek && <details className="low-carb-option">
      <summary>Nigerian snacks</summary>
      <div className="stack">
        {NIGERIAN_SNACKS.map((recipe) => {
          const slot = `snack-${recipe.id}`;
          return <RecipeCard key={recipe.id} title="Snack" recipe={recipe} editor={editor}
            accepted={current.accepted[slot] === recipe.id} busy={busy === slot}
            onAccept={() => accept(slot, recipe)} />;
        })}
      </div>
    </details>}
    {!isDinner && <p className="small muted">Pack perishable foods in an insulated lunch bag with two cold sources.</p>}
    {editingMeal && selected?.slot === editingMeal && <CustomMealSheet date={days[selectedDay]} type={mealName}
      meal={selected.custom} hadIngredients={!!current.accepted[selected.slot]}
      onClose={() => setEditingMeal('')} onSave={async (value) => {
        await saveCustomMeal(ctx, key, selected.slot, value);
        setEditingMeal('');
        showToast(value ? `Your ${mealName} is saved.` : `Suggested ${mealName} restored.`);
      }} />}
  </div>;
}
