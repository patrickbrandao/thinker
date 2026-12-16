import { Navigate, useLocation } from 'react-router';
import { useAgentNameParam } from '../lib/route-params.js';

/**
 * Redirects /harnesses/:agentName/messages → /messages?agent=<name> so the
 * global message log opens pre-filtered to the harness the user came from
 * (e.g. via a Recent Requests "View more" link). Extra query params (like the
 * `?request=` drawer deep-link) are carried through.
 */
export default function AgentMessagesRedirect() {
  const agentName = useAgentNameParam();
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  search.set('agent', agentName);
  return <Navigate to={`/messages?${search.toString()}`} replace />;
}
