import { visitorContext } from '../mocks/visitor.js';
import {
  ApiError,
  apiRequest,
  liveApiEnabled,
  requestJson,
} from './transport.js';

const env = import.meta.env ?? {};
let current = null;
let pendingVisitor = null;
let visitorRegistration = null;
let refreshing = null;
let context = null;
const listeners = new Set();

function setContext(value) {
  context = value;
  for (const listener of listeners) listener();
}
export function getParticipantContext() {
  return context;
}
export function subscribeParticipant(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function authRequest(path, body) {
  let url;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  try {
    const project = new URL(env.VITE_SUPABASE_URL?.trim());
    if (
      project.protocol !== 'https:' ||
      !project.hostname.endsWith('.supabase.co') ||
      project.host !== project.hostname ||
      project.username ||
      project.password ||
      project.pathname !== '/' ||
      project.search ||
      project.hash ||
      !key?.startsWith('sb_publishable_')
    )
      throw new Error();
    url = new URL('/auth/v1/' + path, project);
  } catch {
    throw new ApiError(
      'auth_configuration',
      '로그인 서버 설정을 확인해 주세요.',
    );
  }
  return requestJson(url, { method: 'POST', body, headers: { apikey: key } });
}

function toSession(body) {
  if (
    !body?.access_token ||
    !body.refresh_token ||
    !Number.isFinite(body.expires_in)
  ) {
    throw new ApiError('invalid_session', '로그인 응답을 읽을 수 없어요.');
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
}

function toContext(body) {
  if (
    !/^[PVDS][0-9A-Z]{1,9}$/.test(body?.pseudonym ?? '') ||
    !['tester', 'visitor', 'fixture'].includes(body.participant_type)
  ) {
    throw new ApiError('invalid_participant', '참가자 정보를 읽을 수 없어요.');
  }
  return {
    pseudonym: body.pseudonym,
    participantType: body.participant_type,
    source: body.source,
    expiresAt: body.expires_at,
    displayId: body.display_id || body.pseudonym,
  };
}

async function register(session, body, expectedType) {
  const participant = toContext(
    await apiRequest('participants', {
      token: session.accessToken,
      method: 'POST',
      body,
    }),
  );
  const verified = toContext(
    await apiRequest(`participants/${participant.pseudonym}/context`, {
      token: session.accessToken,
    }),
  );
  if (expectedType && verified.participantType !== expectedType) {
    throw new ApiError('invalid_participant', '참가자 정보를 읽을 수 없어요.');
  }
  current = session;
  setContext(verified);
  return verified;
}

export async function signInTester(email, password) {
  if (!liveApiEnabled || !email?.trim() || !password) {
    throw new ApiError(
      'invalid_credentials',
      '이메일과 비밀번호를 입력해 주세요.',
    );
  }
  const session = toSession(
    await authRequest('token?grant_type=password', {
      email: email.trim(),
      password,
    }),
  );
  return register(session, { registration_id: crypto.randomUUID() });
}

async function registerVisitor(attempt) {
  try {
    attempt.session ??= toSession(await authRequest('signup', {}));
    const participant = await register(
      attempt.session,
      {
        registration_id: attempt.registrationId,
        consent_accepted: true,
        consent_version: attempt.consentVersion,
      },
      'visitor',
    );
    pendingVisitor = null;
    return participant;
  } catch (error) {
    if ([401, 403, 409].includes(error.status)) pendingVisitor = null;
    throw error;
  }
}

export async function signInVisitor({ consentAccepted, consentVersion }) {
  if (consentAccepted !== true || (liveApiEnabled && !consentVersion?.trim())) {
    throw new ApiError(
      'consent_required',
      '현재 동의 문서를 확인하고 동의해 주세요.',
    );
  }
  if (context?.participantType === 'visitor') return context;
  if (context)
    throw new ApiError('participant_session_active', '이미 로그인했어요.');
  if (!liveApiEnabled) {
    setContext(visitorContext);
    return visitorContext;
  }
  if (visitorRegistration) return visitorRegistration;
  if (pendingVisitor?.consentVersion !== consentVersion) {
    pendingVisitor = {
      consentVersion,
      registrationId: crypto.randomUUID(),
      session: null,
    };
  }
  // 등록 요청 또는 문맥 확인에 실패해도 같은 세션과 등록 ID로 다시 요청합니다.
  visitorRegistration = registerVisitor(pendingVisitor).finally(() => {
    visitorRegistration = null;
  });
  return visitorRegistration;
}

function authenticationRequired() {
  return new ApiError('authentication_required', '먼저 로그인해 주세요.', 401);
}

async function accessToken() {
  if (!current) throw authenticationRequired();
  const session = current;
  if (session.expiresAt - Date.now() > 30000) return session.accessToken;
  refreshing ??= authRequest('token?grant_type=refresh_token', {
    refresh_token: session.refreshToken,
  })
    .then((body) => {
      if (current === session) current = toSession(body);
    })
    .catch((error) => {
      if (current === session && [400, 401, 403].includes(error.status)) {
        current = null;
        setContext(null);
      }
      throw error;
    })
    .finally(() => {
      refreshing = null;
    });
  await refreshing;
  if (!current) throw authenticationRequired();
  return current.accessToken;
}

export async function participantRequest(path, options = {}) {
  const participant = context;
  const token = await accessToken();
  if (!participant || participant !== context) throw authenticationRequired();
  try {
    return await apiRequest(`participants/${participant.pseudonym}/${path}`, {
      ...options,
      token,
    });
  } catch (error) {
    if (participant === context && error.status === 401) {
      current = null;
      setContext(null);
    }
    throw error;
  }
}
