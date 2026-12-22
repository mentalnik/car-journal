const $ = (id) => document.getElementById(id);

const screens = ['home', 'feed', 'faults', 'service', 'expenses', 'more', 'fuel', 'repair', 'symptom', 'item', 'part', 'car'].map($);
const tabs = $('tabs');
const menu = $('menu');
const sheet = $('mileage-sheet');
const distanceSheet = $('distance-sheet');

// То, что сейчас загружено из базы
let cars = [];
let records = [];
let carId;
let editing = null;      // запись или машина, которую сейчас правим
let lastTab = 'home';    // куда вернуться из формы
let filter = 'all';
let formPhotos = [];     // фото в открытой форме
let formNumber = 0;      // меняется при каждом открытии формы
let compressing = 0;     // сколько фото ещё обрабатывается

const currentCar = () => cars.find((car) => car.id === carId);
const carRecords = () => records.filter((record) => record.carId === carId);
// Неисправность — это симптом со статусом open или resolved
const findFault = (id) => records.find((r) => r.id === id && r.type === 'symptom' && r.fault);
const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;
// Пункты обслуживания и запчасти хранятся прямо в машине
const listKeys = { item: 'service', part: 'parts' };
const findItem = (id) => (currentCar().service ?? []).find((item) => item.id === id);

/* ---------- Мелкие помощники ---------- */

// «45,5» и «45.5» — это одно и то же число. Пустое поле — null.
function toNumber(text) {
  const clean = text.replace(/\s/g, '').replace(',', '.');
  if (clean === '') return null;
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
}

const format = (n) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const money = (n) => `${format(n)} ₴`;

// Сегодняшняя дата по часам телефона, в виде ГГГГ-ММ-ДД
function today() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const parseDate = (iso) => new Date(`${iso}T00:00:00`);

// Создаёт элемент. Текст пользователя всегда вставляется как текст, не как код.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let toastTimer;
function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2500);
}

function showError(form, message, field) {
  const box = form.querySelector('.error');
  box.textContent = message;
  box.hidden = !message;
  form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

/* ---------- Экраны ---------- */

function show(name) {
  screens.forEach((screen) => { screen.hidden = screen.id !== name; });
  const isTab = ['home', 'feed', 'faults', 'service', 'expenses', 'more'].includes(name);
  if (isTab) lastTab = name;
  tabs.hidden = !isTab;
  tabs.querySelectorAll('[data-screen]').forEach((tab) => {
    // «Обслуживание» и «Расходы» относятся к «Ещё»
    const active = tab.dataset.screen === (['service', 'expenses'].includes(name) ? 'more' : name);
    tab.classList.toggle('active', active);
    tab.toggleAttribute('aria-current', active);
  });
  menu.hidden = sheet.hidden = distanceSheet.hidden = true;
  $('toast').hidden = true;
  window.scrollTo(0, 0);
}

let photoUrl;
function renderHome() {
  const car = currentCar();
  $('car-name').textContent = car.name;
  $('car-info').textContent = [car.year, car.engine].filter(Boolean).join(' · ');
  $('mileage').textContent = car.mileage === null ? '—' : format(car.mileage);

  const select = $('car-select');
  select.hidden = cars.length < 2;
  select.replaceChildren(...cars.map((c) => new Option(c.name, c.id, false, c.id === carId)));

  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = car.photo ? URL.createObjectURL(car.photo) : null;
  const img = $('car-photo');
  img.hidden = !photoUrl;
  if (photoUrl) img.src = photoUrl;
  else img.removeAttribute('src');

  const month = today().slice(0, 7);
  $('month').textContent = new Date().toLocaleDateString('ru-RU', { month: 'long' });
  const sums = totals(carRecords().filter((r) => r.date.startsWith(month)));
  $('total').textContent = format(sums.total);
  $('fuel-total').textContent = money(sums.fuel);
  $('repair-total').textContent = money(sums.repair);
  drawShare($('fuel-bar'), $('repair-bar'), sums);
}

// Полоса «топливо / ремонт»
function drawShare(fuelBar, repairBar, sums) {
  for (const [bar, sum] of [[fuelBar, sums.fuel], [repairBar, sums.repair]]) {
    bar.hidden = !sum;
    bar.style.flex = `${sum} 1 0`;
  }
}

let period = 'month';                 // month, year или all
let cursor = today().slice(0, 7);     // выбранный месяц, ГГГГ-ММ

const monthName = (key) => parseDate(`${key}-01`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });

function renderExpenses() {
  const prefix = { month: cursor, year: cursor.slice(0, 4), all: '' }[period];
  const chosen = carRecords()
    .filter((r) => r.type !== 'symptom' && r.date.startsWith(prefix))
    .sort(newestFirst);
  const sums = totals(chosen);

  $('stepper').hidden = period === 'all';
  $('period-name').textContent = period === 'month' ? monthName(cursor) : cursor.slice(0, 4);
  $('sum-total').textContent = format(sums.total);
  $('sum-fuel').textContent = money(sums.fuel);
  $('sum-fuel-parts').textContent = sums.additive
    ? `топливо ${money(sums.fuel - sums.additive)} · присадки ${money(sums.additive)}`
    : '';
  $('sum-repair').textContent = money(sums.repair);
  drawShare($('sum-fuel-bar'), $('sum-repair-bar'), sums);

  const box = $('breakdown');
  $('breakdown-title').textContent = period === 'month' ? 'Записи' : 'По месяцам';
  if (!chosen.length) {
    box.replaceChildren(el('p', 'empty', 'За это время трат нет.'));
    return;
  }
  if (period === 'month') {
    box.replaceChildren(...chosen.map(entryButton));
    return;
  }
  // Нажатие на месяц открывает его записи
  const months = [...new Set(chosen.map((r) => r.date.slice(0, 7)))];
  box.replaceChildren(...months.map((key) => {
    const m = totals(chosen.filter((r) => r.date.startsWith(key)));
    const button = el('button', 'entry');
    button.type = 'button';
    button.append(
      el('span', 'entry-title', monthName(key)),
      el('strong', '', money(m.total)),
      el('span', 'entry-details', `топливо ${money(m.fuel)} · ремонт ${money(m.repair)}`),
    );
    button.addEventListener('click', () => {
      cursor = key;
      setPeriod('month');
      window.scrollTo(0, 0);
    });
    return button;
  }));
}

function setPeriod(next) {
  period = next;
  $('periods').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === next)));
  renderExpenses();
}

// Строка о присадке: название, количество, цена
function additiveText(r) {
  const parts = [
    r.additiveName,
    r.additiveAmount && `кол-во ${r.additiveAmount}`,
    r.additivePrice != null && money(r.additivePrice),
  ].filter(Boolean);
  return parts.length ? `присадка: ${parts.join(', ')}` : '';
}

// Что написать в карточке записи
function describe(r) {
  if (r.type === 'fuel') {
    return {
      title: `Заправка · ${format(r.liters)} л`,
      details: [
        r.station,
        r.distance === null ? 'км не указаны' : `${format(r.distance)} км`,
        additiveText(r),
        r.note,
      ],
      sum: r.cost === null && r.additivePrice === null ? null : (r.cost ?? 0) + (r.additivePrice ?? 0),
    };
  }
  if (r.type === 'symptom') {
    return {
      title: r.what,
      details: [
        'Симптом',
        r.conditions,
        r.fault === 'open' && 'неисправность открыта',
        r.fault === 'resolved' && 'неисправность решена',
      ],
      sum: null,
    };
  }
  const fault = findFault(r.faultId);
  return {
    title: r.work,
    details: [
      'Ремонт',
      r.part,
      r.mileage !== null && `${format(r.mileage)} км`,
      fault && `по неисправности: ${fault.what}`,
      findItem(r.serviceId) && `обслуживание: ${findItem(r.serviceId).name}`,
    ],
    sum: r.price,
  };
}

// По каким словам искать запись
function searchText(r) {
  const kind = { fuel: 'заправка', repair: 'ремонт', symptom: 'симптом' }[r.type];
  return [kind, r.station, r.note, r.additiveName, r.work, r.part, r.what, r.conditions]
    .filter(Boolean).join(' ').toLowerCase();
}

function renderFeed() {
  const query = $('search').value.trim().toLowerCase();
  const all = carRecords();
  const found = all
    .filter((r) => filter === 'all' || r.type === filter)
    .filter((r) => searchText(r).includes(query))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const list = $('list');
  list.replaceChildren();
  if (!found.length) {
    list.append(el('p', 'empty', all.length ? 'Ничего не нашлось.' : 'Записей пока нет. Нажми «+», чтобы добавить первую.'));
    return;
  }

  let month;
  for (const r of found) {
    const name = parseDate(r.date).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    if (name !== month) {
      month = name;
      list.append(el('h2', 'month', name));
    }
    list.append(entryButton(r));
  }
}

// Строка записи: нажал — открылась для правки
function entryButton(r) {
  const { title, details, sum } = describe(r);
  const day = parseDate(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  const item = el('button', 'entry');
  item.type = 'button';
  item.append(
    el('span', 'entry-title', title),
    el('strong', '', sum === null ? '' : money(sum)),
    el('span', 'entry-details', [day, ...details, r.photos?.length && `фото: ${r.photos.length}`].filter(Boolean).join(' · ')),
  );
  item.addEventListener('click', () => openForm(r.type, r));
  return item;
}

function fillList(list, items, emptyText) {
  list.replaceChildren(...items.map((r) => {
    const row = el('li');
    row.append(entryButton(r));
    return row;
  }));
  if (!items.length) list.append(el('li', 'empty', emptyText));
}

function renderFaults() {
  const faults = carRecords().filter((r) => r.type === 'symptom' && r.fault).sort(newestFirst);
  const open = faults.filter((r) => r.fault === 'open');
  $('home-faults-title').textContent = open.length ? `Открытые неисправности · ${open.length}` : 'Открытые неисправности';
  fillList($('home-faults'), open, 'Открытых нет.');
  fillList($('open-faults'), open, 'Открытых нет. Запиши симптом через «+».');
  fillList($('resolved-faults'), faults.filter((r) => r.fault === 'resolved'), 'Пока пусто.');
}

function renderCars() {
  $('cars').replaceChildren(...cars.map((car) => {
    const button = el('button', 'entry');
    button.type = 'button';
    button.append(
      el('span', 'entry-title', car.name),
      el('strong', '', car.id === carId ? 'выбрана' : ''),
      el('span', 'entry-details', [car.year, car.engine].filter(Boolean).join(' · ')),
    );
    button.addEventListener('click', () => openForm('car', car));
    const row = el('li');
    row.append(button);
    return row;
  }));
}

const shortDay = (iso) => parseDate(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

// Заправки без километров: вписать можно прямо с главной
function renderMissing() {
  const missing = carRecords()
    .filter((r) => r.type === 'fuel' && r.distance === null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  $('missing').hidden = !missing.length;
  $('missing-list').replaceChildren(...missing.slice(0, 3).map((r) => {
    const button = el('button', 'entry');
    button.type = 'button';
    button.append(
      el('span', 'entry-title', `${shortDay(r.date)} · ${format(r.liters)} л`),
      el('strong', 'accent', 'вписать'),
      el('span', 'entry-details', r.station),
    );
    button.addEventListener('click', () => askDistance(r));
    const row = el('li');
    row.append(button);
    return row;
  }));
}

let distanceRecord;
function askDistance(record) {
  const form = $('distance-form');
  distanceRecord = record;
  form.reset();
  showError(form, '');
  $('distance-title').textContent = `Заправка ${shortDay(record.date)}, ${format(record.liters)} л`;
  distanceSheet.hidden = false;
  form.elements.distance.focus(); // сразу открывает клавиатуру
}

$('distance-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const distance = toNumber(form.elements.distance.value);
  if (distance === null || Number.isNaN(distance)) {
    showError(form, 'Впиши километры цифрами.', form.elements.distance);
    return;
  }
  try {
    await store.put('records', { ...distanceRecord, distance });
    await reload();
    distanceSheet.hidden = true;
    showToast('Сохранено');
  } catch (error) {
    failed(error);
  }
});

// Кнопки с тем, что уже вводил раньше: нажал — подставилось
function renderHints(form) {
  const newest = records
    .filter((r) => r.type === 'fuel')
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  form.querySelectorAll('[data-hints]').forEach((box) => {
    const name = box.dataset.hints;
    const values = [...new Set(newest.map((r) => r[name]).filter(Boolean))].slice(0, 5);
    box.replaceChildren(...values.map((value) => {
      const button = el('button', '', value);
      button.type = 'button';
      button.addEventListener('click', () => { form.elements[name].value = value; });
      return button;
    }));
  });
}

const stateNames = { bad: 'просрочено', warn: 'скоро', ok: 'норма', unknown: 'не хватает данных' };

function limitText({ left, unit }) {
  if (left < 0) return `просрочено на ${format(-left)} ${unit}`;
  if (left === 0) return 'пора сейчас';
  return `осталось ${format(left)} ${unit}`;
}

function serviceRow({ item, status }) {
  const { state, used, limits } = status;
  const button = el('button', `service-row ${state}`);
  button.type = 'button';
  const bar = el('span', 'bar');
  const fill = el('i');
  fill.style.width = `${Math.round(used * 100)}%`;
  bar.append(fill);
  const note = state === 'unknown'
    ? 'не хватает данных: впиши, когда делал, и пробег машины'
    : [stateNames[state], limits[1] && limitText(limits[1])].filter(Boolean).join(' · ');
  button.append(
    el('span', 'service-name', item.name),
    el('strong', '', limits[0] ? limitText(limits[0]) : ''),
    bar,
    el('em', '', note),
  );
  button.addEventListener('click', () => openForm('item', item));
  const row = el('li');
  row.append(button);
  return row;
}

function renderService() {
  const car = currentCar();
  const order = { bad: 0, warn: 1, ok: 2, unknown: 3 };
  const items = (car.service ?? [])
    .map((item) => {
      const repairs = carRecords().filter((r) => r.type === 'repair' && r.serviceId === item.id);
      return { item, status: serviceStatus(item, repairs, car.mileage, today()) };
    })
    .sort((a, b) => order[a.status.state] - order[b.status.state] || b.status.used - a.status.used);

  for (const [list, shown] of [[$('home-service'), items.slice(0, 3)], [$('service-list'), items]]) {
    list.replaceChildren(...shown.map(serviceRow));
    if (!shown.length) list.append(el('li', 'empty', 'Пунктов пока нет.'));
  }

  const parts = car.parts ?? [];
  $('parts-list').replaceChildren(...parts.map((part) => {
    const button = el('button', 'entry');
    button.type = 'button';
    button.append(el('span', 'entry-title', part.name), el('strong', '', part.size));
    button.addEventListener('click', () => openForm('part', part));
    const row = el('li');
    row.append(button);
    return row;
  }));
  if (!parts.length) $('parts-list').append(el('li', 'empty', 'Список пуст.'));
}

function render() {
  renderExpenses();
  renderService();
  renderMissing();
  renderHome();
  renderFeed();
  renderFaults();
  renderCars();
}

async function reload() {
  [cars, records] = await Promise.all([store.all('cars'), store.all('records')]);
  if (!currentCar()) carId = cars[0].id;
  render();
}

/* ---------- Формы ---------- */

function showAdditive(open) {
  const button = $('toggle-additive');
  $('additive').hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Убрать присадку' : 'Добавить присадку';
}

// name: fuel, repair, symptom, item, part или car. item — то, что правим, или null для нового.
function openForm(name, item = null) {
  const form = $(name);
  editing = item;
  formNumber += 1;
  formPhotos = [...(item?.photos ?? [])];
  form.reset();
  drawThumbs(form);
  showError(form, '');

  if (form.elements.date) form.elements.date.value = today();
  if (name === 'repair' && currentCar().mileage !== null) {
    form.elements.mileage.value = currentCar().mileage;
  }
  if (name === 'repair') {
    fillFaultSelect(item?.faultId);
    fillServiceSelect();
  }
  if (name === 'item') $('mark-done').hidden = !item;
  if (item) {
    for (const field of form.elements) {
      if (field.name && field.type !== 'checkbox') field.value = item[field.name] ?? '';
    }
  }
  if (name === 'repair') showResolve();
  if (name === 'symptom') setupSymptom(item);
  renderHints(form);
  if (name === 'fuel') showAdditive(Boolean(item?.additiveName || item?.additiveAmount || item?.additivePrice != null));

  // Последнюю машину удалить нельзя
  form.querySelector('[data-delete]').hidden = !item || (name === 'car' && cars.length < 2);
  show(name);
}

// В списке — открытые неисправности и та, что уже связана с этим ремонтом
function fillFaultSelect(linkedId) {
  const faults = carRecords()
    .filter((r) => r.type === 'symptom' && (r.fault === 'open' || (r.fault && r.id === linkedId)))
    .sort(newestFirst);
  $('fault-field').hidden = !faults.length;
  $('repair').elements.faultId.replaceChildren(
    new Option('Не связывать', ''),
    ...faults.map((r) => new Option(r.what, r.id)),
  );
}

function fillServiceSelect() {
  const items = currentCar().service ?? [];
  $('service-field').hidden = !items.length;
  $('repair').elements.serviceId.replaceChildren(
    new Option('Не связывать', ''),
    ...items.map((item) => new Option(item.name, item.id)),
  );
}

// Галочка «решена» нужна, только если выбрана открытая неисправность
function showResolve() {
  const fault = findFault(Number($('repair').elements.faultId.value));
  $('resolve-field').hidden = fault?.fault !== 'open';
}

function setupSymptom(item) {
  const form = $('symptom');
  form.elements.isFault.checked = item ? Boolean(item.fault) : true;
  form.elements.resolved.checked = item?.fault === 'resolved';
  $('is-fault-text').textContent = item ? 'Это неисправность' : 'Создать неисправность';
  $('resolved-field').hidden = !item?.fault;

  $('linked').hidden = !item?.fault;
  if (!item?.fault) return;
  const repairs = records.filter((r) => r.type === 'repair' && r.faultId === item.id).sort(newestFirst);
  fillList($('linked-list'), repairs, 'Пока ничего.');
}

// Читает числовые поля. Если где-то не число, показывает ошибку и возвращает null.
function readNumbers(form, names) {
  const result = {};
  for (const name of names) {
    const value = toNumber(form.elements[name].value);
    if (Number.isNaN(value)) {
      showError(form, 'Здесь нужно число, например 45,5.', form.elements[name]);
      return null;
    }
    result[name] = value;
  }
  return result;
}

const text = (form, name) => form.elements[name].value.trim();

const readers = {
  fuel(form) {
    const withAdditive = !$('additive').hidden;
    const numbers = readNumbers(form, withAdditive
      ? ['liters', 'cost', 'distance', 'additivePrice']
      : ['liters', 'cost', 'distance']);
    if (!numbers) return null;
    if (!numbers.liters) {
      showError(form, 'Впиши, сколько литров залил.', form.elements.liters);
      return null;
    }
    return {
      station: text(form, 'station'),
      note: text(form, 'note'),
      additiveName: withAdditive ? text(form, 'additiveName') : '',
      additiveAmount: withAdditive ? text(form, 'additiveAmount') : '',
      additivePrice: null,
      ...numbers,
    };
  },
  repair(form) {
    const numbers = readNumbers(form, ['price', 'mileage']);
    if (!numbers) return null;
    if (!text(form, 'work')) {
      showError(form, 'Напиши, что сделано.', form.elements.work);
      return null;
    }
    return {
      work: text(form, 'work'),
      part: text(form, 'part'),
      faultId: Number(form.elements.faultId.value) || null,
      serviceId: Number(form.elements.serviceId.value) || null,
      ...numbers,
    };
  },
  item(form) {
    if (!text(form, 'name')) {
      showError(form, 'Напиши, что обслуживать.', form.elements.name);
      return null;
    }
    const numbers = readNumbers(form, ['intervalKm', 'intervalMonths', 'lastKm', 'soonKm', 'soonDays']);
    if (!numbers) return null;
    if (!numbers.intervalKm && !numbers.intervalMonths) {
      showError(form, 'Впиши интервал: в километрах, в месяцах или оба.', form.elements.intervalKm);
      return null;
    }
    if (numbers.intervalMonths && !Number.isInteger(numbers.intervalMonths)) {
      showError(form, 'Месяцы — целым числом.', form.elements.intervalMonths);
      return null;
    }
    return { name: text(form, 'name'), lastDate: form.elements.lastDate.value, ...numbers };
  },
  part(form) {
    if (!text(form, 'name')) {
      showError(form, 'Напиши название детали.', form.elements.name);
      return null;
    }
    return { name: text(form, 'name'), size: text(form, 'size') };
  },
  symptom(form) {
    if (!text(form, 'what')) {
      showError(form, 'Напиши, что случилось.', form.elements.what);
      return null;
    }
    const { isFault, resolved } = form.elements;
    return {
      what: text(form, 'what'),
      conditions: text(form, 'conditions'),
      fault: isFault.checked ? (resolved.checked && editing ? 'resolved' : 'open') : null,
    };
  },
};

async function saveForm(form) {
  if (form.id === 'car') {
    if (!text(form, 'name')) {
      showError(form, 'Напиши марку и модель.', form.elements.name);
      return;
    }
    const data = { name: text(form, 'name'), year: text(form, 'year'), engine: text(form, 'engine') };
    const id = await store.put('cars', { mileage: null, photo: null, ...editing, ...data });
    if (!editing) {
      carId = id;
      await store.setMeta('carId', id);
    }
  } else if (listKeys[form.id]) {
    const data = readers[form.id](form);
    if (!data) return;
    const key = listKeys[form.id];
    const list = currentCar()[key] ?? [];
    const next = editing
      ? list.map((x) => (x.id === editing.id ? { ...x, ...data } : x))
      : [...list, { id: Date.now(), ...data }];
    await store.put('cars', { ...currentCar(), [key]: next });
  } else {
    const data = readers[form.id](form);
    if (!data) return;
    const changed = [{
      ...editing,
      ...data,
      type: form.id,
      carId: editing?.carId ?? carId,
      date: form.elements.date.value || today(),
      photos: formPhotos,
    }];
    // Ремонт может сразу закрыть неисправность
    if (form.id === 'repair' && !$('resolve-field').hidden && form.elements.resolve.checked) {
      changed.push({ ...findFault(data.faultId), fault: 'resolved' });
    }
    await store.putAll('records', changed);
  }
  await reload();
  show(form.id === 'car' && !editing ? 'home' : lastTab);
  showToast('Сохранено');
}

// Своё окно «Удалить?»: системное окно браузер может не показать
function ask(message, action = 'Удалить') {
  const box = $('confirm-sheet');
  $('confirm-yes').textContent = action;
  $('confirm-text').textContent = message;
  box.hidden = false;
  return new Promise((resolve) => {
    const answer = (yes) => { box.hidden = true; resolve(yes); };
    $('confirm-yes').onclick = () => answer(true);
    $('confirm-no').onclick = () => answer(false);
    box.onclick = (event) => { if (event.target === box) answer(false); };
  });
}

async function deleteEditing(form) {
  if (form.id === 'car') {
    if (!await ask(`Удалить «${editing.name}» вместе со всеми записями? Вернуть будет нельзя.`)) return;
    await store.removeCar(editing.id);
  } else if (listKeys[form.id]) {
    if (!await ask(`Удалить «${editing.name}»? Вернуть будет нельзя.`)) return;
    const key = listKeys[form.id];
    await store.put('cars', { ...currentCar(), [key]: currentCar()[key].filter((x) => x.id !== editing.id) });
  } else {
    if (!await ask('Удалить эту запись? Вернуть будет нельзя.')) return;
    await store.remove('records', editing.id);
  }
  await reload();
  show(lastTab);
  showToast('Удалено');
}

// Ошибку базы показываем, а не прячем
const failed = (error) => {
  console.error(error);
  showToast('Не получилось сохранить или прочитать данные');
};

for (const form of ['fuel', 'repair', 'symptom', 'item', 'part', 'car'].map($)) {
  let busy = false; // чтобы двойное нажатие не создало две записи
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    if (compressing) {
      showToast('Подожди, фото ещё обрабатывается');
      return;
    }
    busy = true;
    await saveForm(form).catch(failed);
    busy = false;
  });
  form.querySelector('[data-cancel]').addEventListener('click', () => show(lastTab));
  form.querySelector('[data-delete]').addEventListener('click', () => deleteEditing(form).catch(failed));
}

$('toggle-additive').addEventListener('click', () => showAdditive($('additive').hidden));
$('add-car').addEventListener('click', () => openForm('car'));
$('add-item').addEventListener('click', () => openForm('item'));
$('add-part').addEventListener('click', () => openForm('part'));
$('mark-done').addEventListener('click', () => {
  const item = editing;
  openForm('repair');
  $('repair').elements.serviceId.value = item.id;
  $('repair').elements.work.value = item.name;
});
$('repair').elements.faultId.addEventListener('change', showResolve);
$('symptom').elements.isFault.addEventListener('change', (event) => {
  $('resolved-field').hidden = !editing || !event.target.checked;
});
$('add-fix').addEventListener('click', () => {
  const faultId = editing.id;
  openForm('repair');
  $('repair').elements.faultId.value = faultId;
  showResolve();
});

/* ---------- Меню и кнопки ---------- */

document.querySelectorAll('[data-screen]').forEach((tab) => {
  tab.addEventListener('click', () => show(tab.dataset.screen));
});

document.querySelectorAll('[data-soon]').forEach((button) => {
  button.addEventListener('click', () => {
    menu.hidden = true;
    showToast(button.dataset.soon);
  });
});

$('plus').addEventListener('click', () => { menu.hidden = false; });
menu.querySelectorAll('[data-new]').forEach((button) => {
  button.addEventListener('click', () => openForm(button.dataset.new));
});

for (const overlay of [menu, sheet, distanceSheet]) {
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('[data-close]')) overlay.hidden = true;
  });
}

$('edit-mileage').addEventListener('click', () => {
  const form = $('mileage-form');
  showError(form, '');
  form.elements.mileage.value = currentCar().mileage ?? '';
  sheet.hidden = false;
  form.elements.mileage.select(); // сразу открывает клавиатуру
});

$('mileage-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const mileage = toNumber(form.elements.mileage.value);
  if (mileage === null || Number.isNaN(mileage)) {
    showError(form, 'Впиши пробег цифрами.', form.elements.mileage);
    return;
  }
  try {
    await store.put('cars', { ...currentCar(), mileage });
    await reload();
    sheet.hidden = true;
  } catch (error) {
    failed(error);
  }
});

$('car-select').addEventListener('change', async (event) => {
  carId = Number(event.target.value);
  render();
  await store.setMeta('carId', carId).catch(failed);
});

$('search').addEventListener('input', renderFeed);
$('periods').addEventListener('click', (event) => {
  const chosen = event.target.closest('[data-period]');
  if (chosen) setPeriod(chosen.dataset.period);
});
$('stepper').addEventListener('click', (event) => {
  const button = event.target.closest('[data-step]');
  if (!button) return;
  const [year, month] = cursor.split('-').map(Number);
  const step = Number(button.dataset.step) * (period === 'year' ? 12 : 1);
  const next = new Date(year, month - 1 + step, 1);
  cursor = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
  renderExpenses();
});
$('filters').addEventListener('click', (event) => {
  const chosen = event.target.closest('[data-filter]');
  if (!chosen) return;
  filter = chosen.dataset.filter;
  $('filters').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === chosen)));
  renderFeed();
});

/* ---------- Фото машины ---------- */

// Уменьшает снимок до 1600 px по длинной стороне и сохраняет как JPEG
async function compress(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob) throw new Error('Фото не сжалось');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

$('photo-input').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const car = currentCar();
  try {
    const photo = await compress(file);
    await store.put('cars', { ...car, photo });
    await reload();
  } catch (error) {
    failed(error);
  }
});

/* ---------- Фото в записях ---------- */

let thumbUrls = [];
function drawThumbs(form) {
  const box = form.querySelector('.thumbs');
  if (!box) return;
  thumbUrls.forEach((url) => URL.revokeObjectURL(url));
  thumbUrls = formPhotos.map((blob) => URL.createObjectURL(blob));
  box.replaceChildren(...thumbUrls.map((url, index) => {
    const open = el('button', 'thumb');
    open.type = 'button';
    open.setAttribute('aria-label', 'Открыть фото');
    const image = el('img');
    image.src = url;
    image.alt = '';
    open.append(image);
    open.addEventListener('click', () => {
      $('viewer').querySelector('img').src = url;
      $('viewer').hidden = false;
    });
    const remove = el('button', 'thumb-remove', 'Убрать');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      formPhotos.splice(index, 1);
      drawThumbs(form);
    });
    const cell = el('div');
    cell.append(open, remove);
    return cell;
  }));
}

document.querySelectorAll('.photos input').forEach((input) => {
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    const form = input.closest('form');
    const opened = formNumber;
    compressing += 1;
    try {
      for (const file of files) {
        const photo = await compress(file);
        if (opened !== formNumber) return; // форму уже закрыли и открыли другую
        formPhotos.push(photo);
        drawThumbs(form);
      }
    } catch (error) {
      console.error(error);
      showToast('Это фото не открылось');
    } finally {
      compressing -= 1;
    }
  });
});

$('viewer').addEventListener('click', () => { $('viewer').hidden = true; });

/* ---------- Резервная копия ---------- */

let backupFile;

$('export').addEventListener('click', async () => {
  try {
    const text = await buildBackup(cars, records, carId);
    backupFile = new File([text], `bortzhurnal-${today()}.json`, { type: 'application/json' });
    const size = format(Math.max(0.1, Math.round(backupFile.size / 104857.6) / 10));
    $('save-backup').textContent = `Сохранить файл (${size} МБ)`;
    $('save-backup').hidden = false;
  } catch (error) {
    failed(error);
  }
});

// Отдельная кнопка: iPhone открывает «Поделиться» только сразу после нажатия
$('save-backup').addEventListener('click', async () => {
  try {
    if (navigator.canShare?.({ files: [backupFile] })) {
      await navigator.share({ files: [backupFile] });
    } else {
      const link = el('a');
      link.href = URL.createObjectURL(backupFile);
      link.download = backupFile.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    await store.setMeta('lastExport', today());
    await showLastExport();
    $('save-backup').hidden = true;
  } catch (error) {
    if (error.name !== 'AbortError') failed(error); // AbortError — просто закрыли окно
  }
});

async function showLastExport() {
  const date = await store.getMeta('lastExport');
  $('last-export').textContent = date ? `Последняя копия: ${shortDay(date)} ${date.slice(0, 4)}` : 'Копию ещё не сохраняли.';
}

async function restore(file) {
  let data;
  try {
    data = await readBackup(await file.text());
  } catch (error) {
    console.error(error);
    showToast('Это не копия бортжурнала');
    return;
  }
  const question = `В копии машин: ${data.cars.length}, записей: ${data.records.length}. Всё, что сейчас в журнале, будет заменено. Продолжить?`;
  if (!await ask(question, 'Заменить')) return;
  await store.replaceAll(data);
  carId = data.carId;
  $('save-backup').hidden = true;
  await reload();
  show('home');
  showToast('Восстановлено');
}

$('import').addEventListener('change', (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) restore(file).catch(failed);
});

/* ---------- Запуск ---------- */

// Без интернета работает только опубликованная версия (https)
if (location.protocol === 'https:') {
  navigator.serviceWorker?.register('sw.js').catch(console.error);
}

(async () => {
  navigator.storage?.persist?.(); // просим браузер не стирать данные
  carId = await store.getMeta('carId');
  await reload();
  await showLastExport();
  show('home');
})().catch(failed);
