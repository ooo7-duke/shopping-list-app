import MovedBanner from './components/MovedBanner.jsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './AppContext.jsx';
import ListView from './components/ListView.jsx';
import TripsView from './components/TripsView.jsx';
import StoresView from './components/StoresView.jsx';
import ReceiptsView from './components/ReceiptsView.jsx';
import InsightsView from './components/InsightsView.jsx';
import ExpenseView from './components/ExpenseView.jsx';
import MealPlanView from './components/MealPlanView.jsx';
import AccountSheet from './components/AccountSheet.jsx';
import { SignIn, Onboarding, InviteBanner } from './components/Welcome.jsx';
import { LookupMeter, BackToTop, LookPicker, SiteFooter } from './components/PageExtras.jsx';
import { ListIcon, CartIcon, ReceiptIcon, ChartIcon, BriefcaseIcon, ChevronDown, LogoMark, MenuIcon, ArrowLeftIcon, ArrowRightIcon, BuildingIcon } from './components/Icons.jsx';
import { shoppingListState } from './data/actions.js';
import { can, DEMO_MODE, APP_NAME } from './lib/config.js';
import { initials } from './lib/format.js';

const TABS = [
  { id: 'list', label: 'List', Icon: ListIcon },
  { id: 'stores', label: 'Stores', Icon: BuildingIcon, edit: true },
  { id: 'meals', label: 'Meal planning', Icon: CartIcon, household: true },
  { id: 'receipts', label: 'Receipts', Icon: ReceiptIcon, spend: true },
  { id: 'insights', label: 'Insights', Icon: ChartIcon, spend: true },
  // Private to each person, so it shows whatever their role on the list.
  { id: 'expenses', label: 'Expense Report', Icon: BriefcaseIcon },
];

const readTab = () => location.hash.replace(/^#\//, '') || 'list';
const navState = 'shoppingPage';
const navKey = (trail) => `shopping-page-end:${trail}`;

function useHashTab() {
  const [view, setView] = useState(() => ({ tab: readTab(), back: false, forward: false }));
  const trail = useRef(null);
  const moving = useRef(false);

  function updateView() {
    let entry = history.state?.[navState];
    if (!entry) {
      entry = { id: crypto.randomUUID(), index: 0 };
      history.replaceState({ ...history.state, [navState]: entry }, '');
    }
    let end = trail.current?.id === entry.id ? trail.current.end : entry.index;
    try { end = Math.max(end, Number(sessionStorage.getItem(navKey(entry.id))) || 0); } catch { /* use memory */ }
    trail.current = { id: entry.id, end };
    moving.current = false;
    setView({ tab: readTab(), back: entry.index > 0, forward: entry.index < end });
  }

  useLayoutEffect(() => {
    updateView();
    window.addEventListener('popstate', updateView);
    window.addEventListener('hashchange', updateView);
    return () => {
      window.removeEventListener('popstate', updateView);
      window.removeEventListener('hashchange', updateView);
    };
  }, []);

  function go(tab, replace = false) {
    if (moving.current || readTab() === tab) return;
    const previous = history.state?.[navState];
    if (!previous) return;
    if (replace) {
      history.replaceState(history.state, '', `#/${tab}`);
      updateView();
      window.scrollTo(0, 0);
      return;
    }
    const entry = { id: previous.id, index: previous.index + 1, from: readTab() };
    history.pushState({ ...history.state, [navState]: entry }, '', `#/${tab}`);
    trail.current = { id: entry.id, end: entry.index };
    try { sessionStorage.setItem(navKey(entry.id), String(entry.index)); } catch { /* use memory */ }
    updateView();
    window.scrollTo(0, 0);
  }

  function step(direction) {
    const entry = history.state?.[navState];
    if (!entry || moving.current || (direction < 0 ? entry.index === 0 : entry.index >= (trail.current?.end ?? 0))) return;
    moving.current = true;
    history.go(direction);
  }

  return { ...view, go, step };
}

function Shell() {
  const { user, accounts, account, role, items, toast, dismissToast } = useApp();
  const { tab, go, step, back, forward } = useHashTab();
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tripSelection, setTripSelection] = useState(null);
  const headRef = useRef();

  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  useLayoutEffect(() => {
    if (!headRef.current) return undefined;
    const ro = new ResizeObserver(([e]) => document.documentElement.style.setProperty('--top-h', `${Math.round(e.target.getBoundingClientRect().height)}px`));
    ro.observe(headRef.current);
    return () => ro.disconnect();
  });

  if (user === undefined || (user && accounts === null)) return <div className="signin"><LogoMark width="112" height="112" /></div>;
  if (!user) return <SignIn />;
  if (!account) return <Onboarding />;

  const classicShopping = account.settings?.shoppingLayoutVersion === 1;
  const tabs = [...TABS.slice(0, 1), ...(classicShopping ? [{ id: 'trips', label: 'Trips', Icon: CartIcon }] : []), ...TABS.slice(1)]
    .filter((t) => (!t.edit || can(role, 'edit')) && (!t.spend || can(role, 'spend')) && (!t.household || (account.type === 'household' && account.settings?.mealPlannerVersion !== 0)));
  const [section, mealType, mealDay] = tab.split('/');
  const current = tabs.find((t) => t.id === section) ? section : 'list';
  const mealWeek = mealType === 'lunch' ? 'meals/lunch' : 'meals';
  const isMealDay = current === 'meals' && mealDay !== undefined;
  function backToMealWeek() {
    if (history.state?.[navState]?.from === mealWeek) step(-1);
    else go(mealWeek, true);
  }
  const shoppingTrip = tripSelection?.accountId === account.id ? tripSelection.name : '';
  const { listItems, onList } = shoppingListState(items, shoppingTrip);
  const listCount = onList.length;
  const View = { list: ListView, stores: StoresView, trips: TripsView, meals: MealPlanView, receipts: ReceiptsView, insights: InsightsView, expenses: ExpenseView }[current];

  return (
    <div className="app">
      <header className="topwrap" ref={headRef}>
        {DEMO_MODE && <div className="demo-banner">Demo mode · test data on this device only</div>}
        <div className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setMenu((m) => !m)} aria-label="Menu" aria-expanded={menu} aria-controls="main-menu">
            <MenuIcon />
            {listCount > 0 && <span className="badge">{listCount}</span>}
          </button>
          <button type="button" className="acct grow" onClick={() => setSheet(true)} aria-label="Accounts and people">
            <h1 className="ellipsis">{account.name}</h1>
            <span className={`page-name${current !== 'list' ? ' has-heading' : ''}`}>· {tabs.find((t) => t.id === current)?.label}</span>
            <ChevronDown width="20" height="20" style={{ color: 'var(--bb)', flex: 'none' }} />
          </button>
          <button type="button" className="avatar" onClick={() => setSheet(true)} aria-label="Account menu" style={{ cursor: 'pointer' }}>
            {user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" /> : initials(user.name)}
          </button>
        </div>
      </header>

      {/* On a phone the menu slides in from the hamburger; on a wider screen it stays open on the left. */}
      {menu && <div className="menu-scrim" onClick={() => setMenu(false)} />}
      <nav id="main-menu" className={`menu${menu ? ' open' : ''}`} aria-label="Main">
        <div className="brand"><LogoMark width="30" height="30" /> {APP_NAME}</div>
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} type="button" aria-current={current === id ? 'page' : undefined} onClick={() => { go(id); setMenu(false); }}>
            <Icon />
            <span>{label}</span>
            {id === 'list' && listCount > 0 && <span className="badge">{listCount}</span>}
          </button>
        ))}
      </nav>

      <main className={current === 'insights' || current === 'trips' ? 'wide' : ''}>
        <MovedBanner />
        <InviteBanner />
        {current === 'list' ? <ListView integratedStores={!classicShopping} shoppingTrip={shoppingTrip} listItems={listItems} onList={onList}
          onSelectTrip={(name) => setTripSelection({ accountId: account.id, name })} /> : current === 'meals' ? <MealPlanView key={account.id} mealType={mealType} mealDay={mealDay}
          onChooseType={(type) => go(type === 'lunch' ? 'meals/lunch' : 'meals')}
          onChooseDay={(day) => go(`meals/${mealType === 'lunch' ? 'lunch' : 'dinner'}/${day}`)}
          onWeek={backToMealWeek} /> : <View key={current} />}
        <LookPicker />
        <LookupMeter />
        <SiteFooter />
      </main>
      <nav className="page-history" aria-label="Page navigation">
        <button type="button" className="icon-btn" aria-label="Back to previous page" disabled={!back && !isMealDay} onClick={isMealDay ? backToMealWeek : () => step(-1)}><ArrowLeftIcon /> Back</button>
        <button type="button" className="icon-btn" aria-label="Forward to next page" disabled={!forward} onClick={() => step(1)}>Forward <ArrowRightIcon /></button>
      </nav>
      <BackToTop />

      {sheet && <AccountSheet onClose={() => setSheet(false)} />}
      {toast && (
        <div className="toast" role="status" key={toast.key}>
          <span>{toast.message}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo(); dismissToast(); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
