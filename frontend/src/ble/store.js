import { chunkToCsv, CSV_HEADER } from './csv.js';
import { cutoffDate } from './dates.js';

// IndexedDB 저장소. 샘플 하나씩이 아니라 1초 묶음(chunk) 단위로 넣어서 용량과 쓰기 횟수를 줄입니다.
// 원시 값은 이 기기 안에만 남고 서버로 보내지 않습니다 (AGENTS F12).
const DB_NAME = 'allways-ble-raw';
const STORE = 'chunks';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, {
        keyPath: 'id',
        autoIncrement: true,
      });
      store.createIndex('date', 'date');
      store.createIndex('dateTs', ['date', 'ts0']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let dbPromise = null;
const db = () => (dbPromise ??= openDb());

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

export async function putChunk(chunk) {
  const tx = (await db()).transaction(STORE, 'readwrite');
  tx.objectStore(STORE).add({
    ...chunk,
    ts0: chunk.ts[0],
    count: chunk.ts.length,
  });
  await done(tx);
}

// 저장된 날짜와 샘플 수. 최신 날짜가 먼저 옵니다.
export async function listDates() {
  const tx = (await db()).transaction(STORE, 'readonly');
  const counts = new Map();
  await new Promise((resolve, reject) => {
    const request = tx.objectStore(STORE).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      const { date, count, participant } = cursor.value;
      const row = counts.get(date) ?? {
        date,
        samples: 0,
        participants: new Set(),
      };
      row.samples += count;
      row.participants.add(participant);
      counts.set(date, row);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
  return [...counts.values()]
    .map((r) => ({ ...r, participants: [...r.participants] }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

// 그 날짜의 CSV. 묶음(약 1초) 단위로 시간순이고, 왼발·오른발 묶음이 번갈아 나옵니다.
export async function exportCsv(date) {
  const tx = (await db()).transaction(STORE, 'readonly');
  const index = tx.objectStore(STORE).index('dateTs');
  const parts = [CSV_HEADER + '\n'];
  let participant = null;
  await new Promise((resolve, reject) => {
    const request = index.openCursor(
      IDBKeyRange.bound([date, -Infinity], [date, Infinity]),
    );
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      participant ??= cursor.value.participant;
      parts.push(chunkToCsv(cursor.value));
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
  return {
    blob: new Blob(parts, { type: 'text/csv;charset=utf-8' }),
    participant,
    rows: parts.length - 1,
  };
}

// 보관 기간이 지난 날짜를 지웁니다. 지운 묶음 수를 돌려줍니다.
export async function deleteOld(nowMs = Date.now()) {
  const tx = (await db()).transaction(STORE, 'readwrite');
  let removed = 0;
  const range = IDBKeyRange.upperBound(cutoffDate(nowMs), true);
  tx.objectStore(STORE).index('date').openKeyCursor(range).onsuccess =
    function () {
      const cursor = this.result;
      if (!cursor) return;
      tx.objectStore(STORE).delete(cursor.primaryKey);
      removed++;
      cursor.continue();
    };
  await done(tx);
  return removed;
}

export async function storageEstimate() {
  const estimate = await navigator.storage?.estimate?.();
  return estimate
    ? { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 }
    : null;
}
