/* Верхняя панель навигации Iron Divide: New Era — компонент разметки.
   Слева пять вкладок, по центру оригинальный логотип, справа пять вкладок. Сетка 1fr · auto · 1fr держит логотип строго по центру.
   Маршрутизация не здесь: кнопки несут прежние data-act="go"/"soon" и data-id, их обрабатывает общий обработчик игры.
   Стили — блок «верхняя панель 3.0» в rz-new-era.html; текстура — assets/ui/nav/metal.svg. */
const NavBar = {
  LEFT: ['home', 'pack', 'squad', 'camp', 'missions'],
  RIGHT: ['battles', 'zone', 'shop', 'auction', 'clan'],
  /** одна вкладка; badge — число или «!» (оранжевый индикатор в верхнем углу), 0 — нет */
  tab(id, t, cur, badge, icon) {
    const [name, ic, locked] = t;
    return `<button class="nvt${locked ? ' locked' : ''}${cur ? ' on' : ''}" data-act="${locked ? 'soon' : 'go'}" data-id="${id}"${cur ? ' aria-current="page"' : ''}${locked ? ' aria-disabled="true"' : ''} title="${name}">`
      + `<span class="nvi">${icon(ic, 26)}</span><span class="nvl">${name}</span>${badge ? `<i class="nvb">${badge}</i>` : ''}</button>`;
  },
  /** вся панель: { tabs: TABS, cur: route, badges: {id: n|'!'}, icon: ico, logo, sub } */
  html({ tabs, cur, badges, icon, logo, sub }) {
    const side = (ids, cls) => `<div class="nvg ${cls}">${ids.filter(id => tabs[id]).map(id => this.tab(id, tabs[id], cur === id, badges[id], icon)).join('')}</div>`;
    return side(this.LEFT, 'l')
      + `<div class="nvlogo"><img src="${logo}" alt="Iron Divide: New Era" draggable="false">${sub ? `<small>${sub}</small>` : ''}</div>`
      + side(this.RIGHT, 'r');
  }
};
