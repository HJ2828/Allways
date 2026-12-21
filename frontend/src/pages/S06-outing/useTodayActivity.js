import { useEffect, useState } from 'react';
import { getTodayWalk } from '../../api/walk.js';
import { SYNC_INTERVAL_MS } from '../../ble/config.js';

// The walking API returns this placeholder when it cannot make an observation.
const COLLECTING_TITLE = '오늘 걸음을 모으고 있어요.';

export default function useTodayActivity(enabled = true) {
  const [activity, setActivity] = useState({ status: 'loading' });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let pending = false;

    async function load() {
      if (pending || signal.aborted) return;
      window.clearTimeout(timer);
      pending = true;
      try {
        const record = await getTodayWalk({ signal });
        if (!signal.aborted) setActivity({ status: 'ready', record });
      } catch {
        if (!signal.aborted) setActivity({ status: 'error' });
      } finally {
        pending = false;
        if (!signal.aborted) timer = window.setTimeout(load, SYNC_INTERVAL_MS);
      }
    }

    void load();
    window.addEventListener('focus', load);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener('focus', load);
    };
  }, [enabled]);

  const { status, record } = activity;
  const notice = status === 'loading' ? '불러오는 중이에요.'
    : status === 'error' ? '오늘 기록은 잠시 후 확인해 주세요.'
    : !record ? '오늘 기록이 없어요.' : null;
  const comparison = record?.comparison?.baselineDate
    ? record.comparison.message : null;
  const title = record?.observation?.title;
  const observation = title !== COLLECTING_TITLE ? title : null;
  const reportNotice = record && !comparison && !observation
    ? '비교할 기록을 더 모으고 있어요.' : null;
  return { record, notice, comparison, observation, reportNotice };
}
