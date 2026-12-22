// Хранилище: встроенная база браузера IndexedDB.
// cars — машины, records — записи ленты, meta — настройки.

let dbPromise;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('car-journal', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const cars = db.createObjectStore('cars', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('records', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('meta');
      // Первая машина создаётся только один раз, вместе с базой
      cars.add({ name: 'Mazda 323', year: '1991', engine: '1.7 дизель', mileage: null, photo: null });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

// Одна операция с базой. Ответ приходит, когда данные точно записаны.
async function run(stores, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const store = {
  all: (name) => run(name, 'readonly', (tx) => tx.objectStore(name).getAll()),
  put: (name, value) => run(name, 'readwrite', (tx) => tx.objectStore(name).put(value)),
  // Несколько записей за один раз: сохранятся все или ни одной
  putAll: (name, values) => run(name, 'readwrite', (tx) => {
    values.forEach((value) => tx.objectStore(name).put(value));
  }),
  remove: (name, id) => run(name, 'readwrite', (tx) => tx.objectStore(name).delete(id)),
  getMeta: (key) => run('meta', 'readonly', (tx) => tx.objectStore('meta').get(key)),
  setMeta: (key, value) => run('meta', 'readwrite', (tx) => tx.objectStore('meta').put(value, key)),

  // Восстановление из копии: старое стирается и новое пишется за один раз
  replaceAll: ({ cars, records, carId }) => run(['cars', 'records', 'meta'], 'readwrite', (tx) => {
    const fill = (name, values) => {
      const target = tx.objectStore(name);
      target.clear();
      values.forEach((value) => target.put(value));
    };
    fill('cars', cars);
    fill('records', records);
    tx.objectStore('meta').put(carId, 'carId');
  }),

  // Машина удаляется вместе со своими записями, за один раз
  removeCar: (carId) => run(['cars', 'records'], 'readwrite', (tx) => {
    tx.objectStore('cars').delete(carId);
    tx.objectStore('records').openCursor().onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor) return;
      if (cursor.value.carId === carId) cursor.delete();
      cursor.continue();
    };
  }),
};
