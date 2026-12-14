/**
 * A 403 can refuse the request itself (content or usage policy, safety,
 * moderation) rather than the key. Another key of the same pool would get
 * the same answer, so such a refusal does not rotate the pool (#760).
 */
const REQUEST_REFUSAL_RE =
  /content[_ ]?(?:policy|filter|management)|usage[_ ]policy|policy[_ ]violation|violat(?:es|ion|ing)|moderation|safety|flagged|request[_ ]rejected|\brefus/i;

const CREDENTIAL_RE =
  /api[_ ]?key|invalid[_ ]?(?:key|token|credential)|unauthori[sz]ed|authenticat|expired|revoked|suspended|disabled|billing|quota|credit|balance|subscription/i;

export function isRequestRefusal(status: number, body: string): boolean {
  if (status !== 403 || !body) return false;
  return REQUEST_REFUSAL_RE.test(body) && !CREDENTIAL_RE.test(body);
}
