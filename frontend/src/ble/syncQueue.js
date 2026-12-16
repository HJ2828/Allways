// 보내지 못한 배치를 IndexedDB에 둡니다. 앱을 다시 열어도 남아 있어서 연결이 돌아오면 순서대로 다시 보냅니다.
// 원시 샘플은 들어 있지 않고, 걸음 요약과 이벤트만 있습니다.
const DB_NAME = 'allways-ble-sync';
const STORE = 'queue';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, {
        keyPath: 'id',
        autoIncrement: true,
      });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createIndexedDbQueue() {
  let dbPromise = null;
  const db = () => (dbPromise ??= openDb());
  const run = async (mode, work) => {
    const tx = (await db()).transaction(STORE, mode);
    const result = await new Promise((resolve, reject) => {
      const request = work(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return result;
  };
  return {
    add: (entry) => run('readwrite', (s) => s.add(entry)),
    all: () => run('readonly', (s) => s.getAll()), // 키 순서 = 넣은 순서
    remove: (id) => run('readwrite', (s) => s.delete(id)),
    count: () => run('readonly', (s) => s.count()),
  };
}

// 시험용 메모리 큐 (같은 모양)
export function createMemoryQueue() {
  const rows = [];
  let next = 1;
  return {
    add: async (entry) => {
      rows.push({ ...entry, id: next });
      return next++;
    },
    all: async () => rows.map((r) => structuredClone(r)),
    remove: async (id) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
    },
    count: async () => rows.length,
  };
}
