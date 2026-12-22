import { useEffect, useReducer, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

const storageKey = id => `allways.outing.offer.${id}`;
const readKey = id => `allways.outing.notification-read.${id}`;
const bannerSeenKey = id => `allways.outing.banner-seen.${id}`;
const deadlineKey = id => `allways.outing.next-event.${id}`;
const arrivalTimeKey = id => `allways.outing.arrival-at.${id}`;
const offerChanged = id => `allways-outing-changed-${id}`;
const updatedKey = id => `allways.outing.notice-updated.${id}`;
const generationKey = 'allways.outing.generation';
const activeIdKey = 'allways.outing.active-id';
const preferenceKey = 'allways.outing.suggestions-enabled';
const newOutingId = () => crypto.getRandomValues(new Uint32Array(2)).join('-');
const demoDelays = { approved: 30000, 'quick-return': 1000 };
const timedTransitions = { approved: 'running', 'quick-return': 'arrived' };
const previews = {
  'insole-charging': 'outside',
  default: 'outside', 'pre-arrival': 'new', suggestion: 'deferred', approved: 'approved',
  'arrival-summary': 'arrived', 'arrival-no-action': 'arrived-without-action',
  'ac-off': 'outside', 'ac-scheduled': 'approved', 'ac-cooling': 'arrived',
  'routines-empty': 'outside', 'routines-scheduled': 'approved', reservation: 'approved',
  'notifications-offer': 'new', 'notifications-approved': 'approved', 'notifications-empty': 'outside',
  'walk-preview': 'outside', devices: 'outside', care: 'outside', menu: 'outside', 'notification-settings': 'outside', unavailable: 'outside',
};
const homeStates = ['default', 'pre-arrival', 'arrival-summary', 'arrival-no-action'];
const arrivals = {
  arrived: 'arrival-summary', 'arrived-without-action': 'arrival-no-action',
  'arrived-after-cancel': 'arrival-no-action', 'arrived-after-mute': 'arrival-no-action',
  'arrived-suppressed': 'arrival-no-action',
};

function saveOffer(id, offer, at = Date.now()) {
  const previous = sessionStorage.getItem(storageKey(id));
  if ((previous !== offer && !(offer === 'deferred' && previous === 'new')) ||
      !sessionStorage.getItem(updatedKey(id))) sessionStorage.setItem(updatedKey(id), String(at));
  sessionStorage.setItem(storageKey(id), offer);
  if (Object.hasOwn(demoDelays, offer)) {
    sessionStorage.setItem(deadlineKey(id), String(Date.now() + demoDelays[offer]));
  } else sessionStorage.removeItem(deadlineKey(id));
  window.dispatchEvent(new Event(offerChanged(id)));
}
const arrivalOutcomes = {
  new: 'arrived-without-action', deferred: 'arrived-without-action',
  cancelled: 'arrived-after-cancel', muted: 'arrived-after-mute', suppressed: 'arrived-suppressed',
  approved: 'arrived', running: 'arrived', 'quick-return': 'arrived',
};

function timedEvent(offer, due, arrivalAt, now = Date.now()) {
  const arrival = arrivalOutcomes[offer];
  if (arrival && arrivalAt && now >= arrivalAt) return { offer: arrival, at: arrivalAt };
  if (timedTransitions[offer] && due && now >= due) return { offer: timedTransitions[offer], at: due };
  return null;
}
function nextReturnOffer() {
  return localStorage.getItem(preferenceKey) === 'false' ? 'suppressed' : 'new';
}

export default function useOutingFlow(outing, live) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [clock, setClock] = useState(Date.now);
  const [bannerOutingId, setBannerOutingId] = useState(null);
  const [, refresh] = useReducer(value => value + 1, 0);
  const generation = sessionStorage.getItem(generationKey);
  const entryId = location.state?.outingId;
  const obsolete = Boolean(entryId && generation && generation !== location.state?.generation);
  const outingId = obsolete ? sessionStorage.getItem(activeIdKey) ?? generation : entryId;
  const requested = obsolete ? 'default' : params.get('state') ?? 'default';
  const initialOffer = live ? 'outside' : previews[requested] ?? 'outside';
  const saved = (outingId && sessionStorage.getItem(storageKey(outingId))) ?? initialOffer;
  const deadline = outingId ? Number(sessionStorage.getItem(deadlineKey(outingId))) : 0;
  const arrivalAt = outingId ? Number(sessionStorage.getItem(arrivalTimeKey(outingId))) : 0;
  const event = timedEvent(saved, deadline, arrivalAt, clock);
  const offer = event?.offer ?? saved;
  const updatedAt = event?.at ?? (outingId && Number(sessionStorage.getItem(updatedKey(outingId))));
  const elapsedMinutes = Math.max(0, Math.floor((clock - (updatedAt || clock)) / 60000));
  const notificationTime = elapsedMinutes ? `${elapsedMinutes}분 전` : '방금 전';
  const minutesToArrival = arrivalAt ? Math.min(outing.suggestion.minutesToArrival, Math.max(0, Math.ceil((arrivalAt - clock) / 60000))) : outing.suggestion.minutesToArrival;
  const running = offer === 'running' || offer === 'quick-return';
  const powerRevealKey = offer === 'quick-return' && outingId
    ? `allways.outing.power-revealed.${outingId}` : null;
  const hasNotification = !['outside', 'offer-suppressed', 'suppressed', 'arrived-suppressed'].includes(offer);
  const storedRead = outingId && sessionStorage.getItem(readKey(outingId));
  const unread = hasNotification && (storedRead == null ? ['offered', 'new', 'deferred'].includes(offer) : storedRead === 'false');
  let inbox = 'notifications-offer';
  if (!hasNotification) inbox = 'notifications-empty';
  else if (running || offer === 'approved' || offer === 'arrived') inbox = 'notifications-approved';
  const beforeReturn = ['outside', 'offered', 'offer-suppressed'].includes(offer);
  const home = arrivals[offer] ?? (beforeReturn ? 'default' : 'pre-arrival');
  const routineExecuted = running || offer === 'arrived';
  function powerKey(device) {
    const phase = device.afterArrival && routineExecuted ? 'after-cooling' : 'initial';
    return `allways.outing.power.${outingId}.${device.name}.${phase}`;
  }
  const devices = outing.devices.map(device => {
    const stored = outingId && sessionStorage.getItem(powerKey(device));
    const on = stored == null ? (device.afterArrival && routineExecuted ? true : device.on) : stored === 'on';
    let status = '꺼짐';
    if (on) status = device.afterArrival?.status ?? (device.on ? device.status : '켜짐');
    else if (device.afterArrival && offer === 'approved') status = outing.approval.schedule;
    return { ...device, on, status };
  });
  const cooling = devices.some(device => device.afterArrival && device.on);
  const ac = cooling ? 'ac-cooling' : offer === 'approved' ? 'ac-scheduled' : 'ac-off';
  function togglePower(device) {
    if (!outingId) return;
    sessionStorage.setItem(powerKey(device), device.on ? 'off' : 'on');
    if (device.afterArrival && (running || ['new', 'deferred'].includes(offer))) {
      sessionStorage.setItem(updatedKey(outingId), String(Date.now()));
      window.dispatchEvent(new Event(offerChanged(outingId)));
    }
    refresh();
  }
  const routines = offer === 'approved' ? 'routines-scheduled' : 'routines-empty';

  function current(screen) {
    if (homeStates.includes(screen) || !Object.hasOwn(previews, screen)) return home;
    if (screen.startsWith('notifications-')) return inbox;
    if (screen.startsWith('ac-')) return ac;
    if (screen.startsWith('routines-')) return routines;
    if (screen === 'reservation' && offer !== 'approved' && !running) return routines;
    if (screen === 'approved' && offer !== 'approved') return home;
    if (screen === 'suggestion' && !['new', 'deferred'].includes(offer)) return home;
    return screen;
  }
  const state = current(requested);
  const trail = obsolete ? [] : location.state?.trail ?? [];
  const parent = current(trail.at(-1) ?? home);
  const suggestionsEnabled = localStorage.getItem(preferenceKey) !== 'false';
  const bannerActive = bannerOutingId === outingId && suggestionsEnabled && (
    (state === 'default' && offer === 'offered') ||
    (state === 'pre-arrival' && offer === 'new')
  );
  // Keep the shown marker when leaving home so a tab switch cannot replay the banner.
  if (bannerOutingId && !bannerActive) setBannerOutingId(null);

  useEffect(() => {
    if (outingId && !obsolete && state === requested) return;
    const id = outingId ?? newOutingId();
    if (!outingId) {
      sessionStorage.setItem(activeIdKey, id);
      saveOffer(id, initialOffer);
      sessionStorage.setItem(readKey(id), String(!['new', 'outside'].includes(initialOffer)));
    }
    const next = new URLSearchParams(params);
    next.set('state', state);
    setParams(next, { replace: true, state: { ...(obsolete ? {} : location.state), outingId: id, generation } });
  }, [outingId, state, requested, initialOffer, params, setParams, location.state, obsolete, generation]);

  // 열린 화면과 무관하게 예약 실행·도착 마감을 같은 시계로 처리합니다.
  useEffect(() => {
    if (!outingId) return;
    let timer;
    function sync(trigger) {
      window.clearTimeout(timer);
      const phase = sessionStorage.getItem(storageKey(outingId));
      if (!phase) return;
      const now = Date.now();
      let stamp = Number(sessionStorage.getItem(updatedKey(outingId)));
      if (!stamp) {
        stamp = now;
        sessionStorage.setItem(updatedKey(outingId), String(stamp));
      }
      let arrival = Number(sessionStorage.getItem(arrivalTimeKey(outingId)));
      if (!arrival && arrivalOutcomes[phase]) {
        arrival = stamp + outing.suggestion.minutesToArrival * 60000;
        sessionStorage.setItem(arrivalTimeKey(outingId), String(arrival));
      }
      let due = Number(sessionStorage.getItem(deadlineKey(outingId)));
      if (!due && timedTransitions[phase]) {
        due = now + demoDelays[phase];
        sessionStorage.setItem(deadlineKey(outingId), String(due));
      }
      // 버튼 처리 중에는 함께 요청한 화면 이동이 먼저 반영되도록 타이머만 재설정합니다.
      if (trigger?.type !== change) setClock(now);
      const next = timedEvent(phase, due, arrival, now);
      if (next) {
        saveOffer(outingId, next.offer, next.at);
        refresh();
        return;
      }
      if (['outside', 'offered', 'offer-suppressed'].includes(phase)) return;
      const waits = [60000 - Math.max(0, now - stamp) % 60000];
      if (arrival && arrivalOutcomes[phase]) waits.push(arrival - now);
      if (due && timedTransitions[phase]) waits.push(due - now);
      timer = window.setTimeout(sync, Math.max(1, Math.min(...waits)));
    }
    const change = offerChanged(outingId);
    window.addEventListener(change, sync);
    window.addEventListener('focus', sync);
    sync();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(change, sync);
      window.removeEventListener('focus', sync);
    };
  }, [outingId, outing.suggestion.minutesToArrival]);

  useEffect(() => {
    if (live || !outingId || state !== 'default') return;
    const timer = window.setTimeout(() => {
      saveOffer(outingId, nextReturnOffer());
      const next = new URLSearchParams(params);
      next.set('state', 'pre-arrival');
      setParams(next, { replace: true, state: location.state });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [live, outingId, state, params, setParams, location.state]);

  useEffect(() => {
    if (!live || !outingId || sessionStorage.getItem(bannerSeenKey(outingId))) return;
    const atEntry = state === 'default' && offer === 'outside';
    if (!atEntry && !(state === 'pre-arrival' && offer === 'new' && unread)) return;

    const timer = window.setTimeout(() => {
      if (sessionStorage.getItem(storageKey(outingId)) !== offer ||
          sessionStorage.getItem(bannerSeenKey(outingId))) return;
      const enabled = nextReturnOffer() !== 'suppressed';
      if (atEntry) saveOffer(outingId, enabled ? 'offered' : 'offer-suppressed');
      if (enabled) {
        sessionStorage.setItem(bannerSeenKey(outingId), 'true');
        setBannerOutingId(outingId);
      } else refresh();
    }, atEntry ? 1000 : 0);
    return () => window.clearTimeout(timer);
  }, [live, offer, outingId, state, unread]);

  function showState(screen, decision, replace = true, id = outingId ?? newOutingId()) {
    const stored = sessionStorage.getItem(storageKey(id)) ?? offer;
    const nextEvent = timedEvent(stored, Number(sessionStorage.getItem(deadlineKey(id))), Number(sessionStorage.getItem(arrivalTimeKey(id))));
    if (nextEvent) saveOffer(id, nextEvent.offer, nextEvent.at);
    const latest = nextEvent?.offer ?? stored;
    const pending = ['new', 'deferred'].includes(latest) || (latest === 'offered' && decision === 'deferred');
    if (['approved', 'deferred', 'muted'].includes(decision) && !pending) { refresh(); return; }
    if ((decision === 'running' || decision === 'quick-return') && latest !== 'approved') { refresh(); return; }
    if (decision === 'approved' && cooling) { refresh(); return; }
    // 실행 시각을 넘긴 예약은 오래 열린 화면에서도 취소할 수 없습니다.
    if (decision === 'cancelled' && latest !== 'approved') { refresh(); return; }
    if (decision !== undefined && decision !== latest) saveOffer(id, decision);
    const next = new URLSearchParams(params);
    next.set('state', screen);
    setParams(next, { replace, state: { outingId: id, generation, trail: replace ? [] : [...trail, state] } });
  }
  function open(screen) {
    if (screen !== state) showState(screen, undefined, false);
  }
  function back() {
    if (trail.length) navigate(-1);
    else showState(home);
  }
  function openInbox() {
    showState(inbox, offer === 'new' ? 'deferred' : undefined, false);
  }
  function markRead() {
    if (!outingId || !unread) return;
    sessionStorage.setItem(readKey(outingId), 'true');
    refresh();
  }
  function openNotificationAction(screen) {
    const id = outingId ?? newOutingId();
    sessionStorage.setItem(readKey(id), 'true');
    if (screen === state) { refresh(); return; }
    showState(screen, screen === 'suggestion' ? 'deferred' : undefined, false, id);
  }
  function setUnreadOnly(value) {
    setParams(params, { replace: true, state: { ...location.state, unreadOnly: value } });
  }
  // 메뉴 > 알림 설정의 귀가 제안 알림 토글. 다시 켜면 다음 귀가부터 제안이 옵니다.
  // 끌 때 아직 답하지 않은 제안이 와 있으면 '이런 제안 받지 않기'와 같이 그 제안도 끕니다.
  function setSuggestionsEnabled(value) {
    localStorage.setItem(preferenceKey, String(value));
    const pending = outingId && sessionStorage.getItem(storageKey(outingId));
    if (!value) {
      if (live && ['outside', 'offered'].includes(pending)) saveOffer(outingId, 'offer-suppressed');
      else if (['new', 'deferred'].includes(pending)) saveOffer(outingId, 'muted');
    }
    refresh();
  }
  function optOut() {
    localStorage.setItem(preferenceKey, 'false');
    showState('pre-arrival', 'muted');
  }
  function restartDemo() {
    const id = newOutingId();
    sessionStorage.setItem(generationKey, id);
    sessionStorage.setItem(activeIdKey, id);
    saveOffer(id, 'outside');
    sessionStorage.setItem(readKey(id), 'false');
    setParams({ state: 'default' }, { replace: true, state: { outingId: id, generation: id } });
    window.scrollTo(0, 0);
  }
  function finishDemo() { showState('pre-arrival', 'quick-return'); }
  function executeCooling() { if (offer === 'approved') showState('pre-arrival', 'running'); }
  function beginReturn() {
    const decision = offer === 'offer-suppressed' ? 'suppressed' : nextReturnOffer();
    if (offer === 'offered' && decision === 'new') setBannerOutingId(outingId);
    showState('pre-arrival', decision);
  }
  function dismissBanner() {
    setBannerOutingId(null);
    if (state === 'pre-arrival' && offer === 'new') showState('pre-arrival', 'deferred');
  }

  return { state, offer, home, ac, notificationTime, minutesToArrival, devices, togglePower, routines, parent, running, powerRevealKey, showState, open, back,
    beginReturn, optOut, suggestionsEnabled, setSuggestionsEnabled, executeCooling, finishDemo, restartDemo, hasNotification,
    automaticBanner: live ? bannerActive : state === 'pre-arrival' && offer === 'new' && unread,
    dismissBanner,
    inbox, unread, openInbox, markRead, openNotificationAction,
    unreadOnly: Boolean(location.state?.unreadOnly), setUnreadOnly };
}
