// Резервная копия: один файл JSON, фото внутри него в виде текста.

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function fromDataUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/')) throw new Error('Не фото');
  return (await fetch(url)).blob();
}

async function buildBackup(cars, records, carId) {
  const data = {
    app: 'car-journal',
    version: 1,
    carId,
    cars: await Promise.all(cars.map(async (car) => ({
      ...car,
      photo: car.photo ? await toDataUrl(car.photo) : null,
    }))),
    records: await Promise.all(records.map(async (record) => ({
      ...record,
      photos: await Promise.all((record.photos ?? []).map(toDataUrl)),
    }))),
  };
  return JSON.stringify(data);
}

// Сначала проверяем весь файл. Если что-то не так, бросаем ошибку и ничего не трогаем.
async function readBackup(text) {
  const data = JSON.parse(text);
  const check = (ok) => { if (!ok) throw new Error('Это не копия бортжурнала'); };
  const isId = (n) => Number.isInteger(n) && n > 0;
  const isNumber = (n) => n == null || Number.isFinite(n);

  check(data?.app === 'car-journal' && data.version === 1);
  check(Array.isArray(data.cars) && data.cars.length && Array.isArray(data.records));
  for (const car of data.cars) {
    check(isId(car.id) && typeof car.name === 'string' && isNumber(car.mileage));
    check(Array.isArray(car.service ?? []) && Array.isArray(car.parts ?? []));
  }
  for (const r of data.records) {
    check(isId(r.id) && isId(r.carId) && ['fuel', 'repair', 'symptom'].includes(r.type));
    check(/^\d{4}-\d{2}-\d{2}$/.test(r.date));
    check([r.liters, r.cost, r.distance, r.additivePrice, r.price, r.mileage].every(isNumber));
  }

  return {
    carId: data.carId,
    cars: await Promise.all(data.cars.map(async (car) => ({
      ...car,
      photo: car.photo ? await fromDataUrl(car.photo) : null,
    }))),
    records: await Promise.all(data.records.map(async (record) => ({
      ...record,
      photos: await Promise.all((record.photos ?? []).map(fromDataUrl)),
    }))),
  };
}
